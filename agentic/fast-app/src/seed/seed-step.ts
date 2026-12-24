// Shared seed-if-empty orchestration: computes which tables should be skipped
// because they already hold rows (or point at a skipped table), plans only the
// unseeded tail per table, runs batched inserts level by level, and reports
// landed rows after each level so callers can persist them atomically.

import { seedPlan } from '../app-spec/seed-plan';
import { parseSeedRef } from '../app-spec/seed-refs';
import type { AppSpec, SeedRow } from '../app-spec/types';
import type { GraphqlExecute, LiveMetaTable } from '../meta/live-meta';
import { type FieldRules, normalizeKey } from '../meta/live-meta-index';
import {
  type LandedRows,
  runSeed,
  type SeededIds,
  type SeedOptions,
  type SeedSession
} from './seed';
import { countRows } from './seed-empty';

/** A table whose new sample rows the step left out, and why. */
export type SkippedSeed = {
  table: string;
  rows: number;
  /** `points-at`: its rows point at `at`, whose rows have no ids. */
  why: 'has-rows' | 'uncounted' | 'points-at';
  at?: string;
};

export type FindSkippedSeedTablesInput = {
  spec: AppSpec;
  tables: readonly LiveMetaTable[];
  session: { endpoint: string; token: string };
  from: Readonly<Record<string, number>>;
  seedIfEmpty: readonly string[];
  seededIds: Readonly<SeededIds>;
  execute?: GraphqlExecute;
};

export type RunSeedStepInput = {
  /** The spec whose `seed` rows are applied. */
  spec: AppSpec;
  /** Live `_meta` tables from the app data endpoint. */
  tables: readonly LiveMetaTable[];
  /** Owner session on the app data endpoint. */
  session: SeedSession;
  /** Already-landed row ids per normalized table key (null for skipped rows). */
  seeded?: Readonly<SeededIds>;
  /** Per-table starting index; defaults to `seeded[normalizeKey(table)]?.length ?? 0`. */
  from?: Readonly<Record<string, number>>;
  /**
   * Tables that should only receive sample rows while empty.
   * Defaults to every table in `spec.seed` whose starting index is 0.
   */
  seedIfEmpty?: readonly string[];
  rules?: FieldRules;
  signal?: AbortSignal;
  execute?: GraphqlExecute;
  wrapRequest?: SeedOptions['wrapRequest'];
  /** Called once skipped tables have been recorded in `ids`, before inserts start. */
  onSkipped?: (skipped: SkippedSeed[], ids: SeededIds) => Promise<void> | void;
  /** Called after each dependency level lands, with the updated cumulative `ids`. */
  onLevel?: (landed: LandedRows[], ids: SeededIds) => Promise<void> | void;
  note?: (text: string) => void;
};

export type SeedStepResult = {
  /** The tables that got rows. */
  seeded: string[];
  /** Total rows inserted in this step. */
  inserted: number;
  /** Number of GraphQL mutation requests executed. */
  requests: number;
  /** Tables whose sample rows were skipped and why. */
  skipped: SkippedSeed[];
  /** Cumulative landed ids per normalized table key after this step. */
  ids: SeededIds;
};

const rowsOf = (spec: AppSpec, table: string): SeedRow[] => spec.seed?.[table] ?? [];

function cloneIds(ids: Readonly<SeededIds>): SeededIds {
  return Object.fromEntries(Object.entries(ids).map(([k, list]) => [k, [...list]]));
}

/** Human-readable summary of sample rows skipped during seeding. */
export function skippedSeedText(skipped: readonly SkippedSeed[]): string {
  const tables = skipped.map(({ table, why, at }) => {
    if (why === 'points-at') return `${table} (its rows point at ${at})`;
    return `${table} (${why === 'has-rows' ? 'has rows' : "its rows couldn't be counted"})`;
  });
  return `Sample rows skipped: ${tables.join(', ')}.`;
}

/**
 * Counts remaining unseeded rows in `spec.seed` given previously landed `seeded` ids.
 */
export function pendingSeedRowCount(
  spec: Pick<AppSpec, 'seed'>,
  seeded: Readonly<SeededIds> = {}
): number {
  let remaining = 0;
  for (const [table, rows] of Object.entries(spec.seed ?? {})) {
    if (!Array.isArray(rows) || !rows.length) continue;
    const landed = seeded[normalizeKey(table)]?.length ?? 0;
    if (rows.length > landed) remaining += rows.length - landed;
  }
  return remaining;
}

/**
 * Determines which tables should be skipped: tables in `seedIfEmpty` that
 * already hold rows (or cannot be counted), then transitively any table whose
 * new rows reference a row with no id.
 */
export async function findSkippedSeedTables(
  input: FindSkippedSeedTablesInput
): Promise<SkippedSeed[]> {
  const { spec, from, seedIfEmpty, seededIds } = input;
  const fresh = Object.keys(from).filter((table) => rowsOf(spec, table).length > (from[table] ?? 0));
  const asked = seedIfEmpty.filter((table) => fresh.includes(table));
  const counts = asked.length
    ? await countRows(asked, input.tables, input.session, { execute: input.execute })
    : new Map<string, number | null>();
  const skipped = asked.flatMap<Omit<SkippedSeed, 'rows'>>((table) => {
    const count = counts.get(table);
    return count === 0 ? [] : [{ table, why: count === null ? 'uncounted' : 'has-rows' }];
  });
  const left = (table: string) => skipped.some((s) => s.table === table);
  // A landed row has an id unless it was skipped; a new row of a skipped table has none.
  const withoutId = (table: string, index: number) =>
    left(table) || (index < (from[table] ?? 0) && !seededIds[normalizeKey(table)]?.[index]);
  for (let grew = true; grew;) {
    grew = false;
    for (const table of fresh) {
      if (left(table)) continue;
      const target = rowsOf(spec, table)
        .slice(from[table] ?? 0)
        .flatMap((row) => Object.values(row).map(parseSeedRef))
        .find((ref) => ref && withoutId(ref.table, ref.index));
      if (!target) continue;
      skipped.push({ table, why: 'points-at', at: target.table });
      grew = true;
    }
  }
  return skipped.map((s) => ({ ...s, rows: rowsOf(spec, s.table).length - (from[s.table] ?? 0) }));
}

/**
 * Runs the seed step for an AppSpec: skips non-empty tables (and dependents),
 * inserts only unseeded rows level-by-level, and reports landed ids via callbacks.
 */
export async function runSeedStep(input: RunSeedStepInput): Promise<SeedStepResult> {
  const { spec, tables, session } = input;
  const ids = cloneIds(input.seeded ?? {});
  const seedTables = Object.keys(spec.seed ?? {});

  const from: Record<string, number> = {};
  for (const table of seedTables) {
    from[table] = input.from?.[table] ?? (ids[normalizeKey(table)]?.length ?? 0);
  }
  const seedIfEmpty =
    input.seedIfEmpty ?? seedTables.filter((table) => (from[table] ?? 0) === 0);

  const skipped = await findSkippedSeedTables({
    spec,
    tables,
    session,
    from,
    seedIfEmpty,
    seededIds: ids,
    execute: input.execute
  });

  // Tables skipped because their row count could not be read (and dependents
  // that point at them) are skipped for this run only — never recorded as
  // permanently seeded `null` placeholders — so a later retry once counts
  // succeed can still insert their rows.
  const transientTables = new Set<string>();
  for (const entry of skipped) {
    if (entry.why === 'uncounted') transientTables.add(entry.table);
  }
  let grewTransient = true;
  while (grewTransient) {
    grewTransient = false;
    for (const entry of skipped) {
      if (
        entry.why === 'points-at' &&
        entry.at &&
        transientTables.has(entry.at) &&
        !transientTables.has(entry.table)
      ) {
        transientTables.add(entry.table);
        grewTransient = true;
      }
    }
  }

  const effectiveFrom = { ...from };
  for (const { table } of skipped) {
    const specRows = rowsOf(spec, table);
    effectiveFrom[table] = specRows.length;
    if (transientTables.has(table)) continue;
    const key = normalizeKey(table);
    const before = ids[key] ?? [];
    ids[key] = specRows.map((_, i) => before[i] ?? null);
  }

  if (skipped.length) {
    input.note?.(skippedSeedText(skipped));
    await input.onSkipped?.(skipped, cloneIds(ids));
  }

  const totalToInsert = seedTables.reduce((sum, table) => {
    const remaining = rowsOf(spec, table).length - (effectiveFrom[table] ?? 0);
    return sum + Math.max(0, remaining);
  }, 0);

  if (totalToInsert === 0) {
    return { seeded: [], inserted: 0, requests: 0, skipped, ids };
  }

  const steps = seedPlan(spec, tables, { from: effectiveFrom });
  const result = await runSeed(steps, tables, session, {
    rules: input.rules,
    seeded: ids,
    signal: input.signal,
    execute: input.execute,
    wrapRequest: input.wrapRequest,
    onLevel: async (landed) => {
      for (const { table, from: first, ids: created } of landed) {
        const key = normalizeKey(table);
        const before = ids[key] ?? [];
        ids[key] = [
          ...Array.from({ length: first }, (_, i) => before[i] ?? null),
          ...created
        ];
      }
      await input.onLevel?.(landed, cloneIds(ids));
    }
  });

  return {
    seeded: steps.filter((step) => step.rows.length).map((step) => step.table),
    inserted: result.inserted,
    requests: result.requests,
    skipped,
    ids: result.ids
  };
}

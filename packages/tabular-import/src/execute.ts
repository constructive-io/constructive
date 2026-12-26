import { comparable, present } from './key-values';
import type { ForeignKeyEdge, NormalizedImportPlan, NormalizedRow, TableImportStage } from './normalize';
import type { PlannedRow } from './plan';
import { delay, sendWithRetry } from './retry';
import { type ImportRunManifest, type ImportRunTable, type ImportRunTransport, newRunId, runJournal } from './run';
import type { FailedRow, FieldKind, ImportTable } from './types';
import { parseValue } from './values';
import { defaultClassifyError, type WriteOptions, type WriteProgress, writeRows } from './writer';

type Values = Record<string, unknown>;

export type WorkbookTableOptions = Pick<WriteOptions, 'duplicateMode' | 'matchKey' | 'updateColumns' | 'ownerValues'>;

export type ExecuteWorkbookOptions =
  Omit<WriteOptions, keyof WorkbookTableOptions | 'onProgress'> & {
    runId?: string;
    tables?: Readonly<Record<string, WorkbookTableOptions>>;
    /** Create a referenced parent that does not exist, from its key values: every table, or the named ones. */
    createMissingParents?: boolean | readonly string[];
    /** Metadata of parent tables that are only in the database. */
    parentTables?: readonly ImportTable[];
    onProgress?: (progress: WriteProgress, table: string) => void;
  };

export type WorkbookFailedRow = FailedRow & { sourceSheet: string };

export type WorkbookTableResult = {
  table: string;
  total: number;
  added: number;
  updated: number;
  skipped: number;
  /** Missing parents created in this table for its children. */
  parentsCreated: number;
  failures: WorkbookFailedRow[];
  notSent: number;
};

export type WorkbookExecutionResult = {
  outcome: 'done' | 'stopped' | 'cancelled';
  stopReason: string | null;
  /** Parents first. */
  tables: WorkbookTableResult[];
  manifest: ImportRunManifest;
};

type TableState = {
  table?: ImportTable;
  transport?: ImportRunTransport;
  entry: ImportRunTable;
  result: WorkbookTableResult;
};

type ParentKeys = {
  columns: string[];
  ids: Map<string, string>;
  /** Keys of planned rows that did not reach the table. */
  failed: Set<string>;
};

type Reference = { edge: ForeignKeyEdge; from: string[]; to: string[]; column: string | null };

const NUMERIC_KINDS = new Set<FieldKind>(['integer', 'bigint', 'decimal']);

const primaryColumns = (table: ImportTable | undefined) => new Set([
  ...table?.fields.filter((field) => field.primaryKey).map((field) => field.name) ?? [],
  ...table?.uniqueConstraints?.filter((constraint) => constraint.isPrimary).flatMap((constraint) => constraint.columns) ?? []
]);

function assertExecutable(plan: NormalizedImportPlan) {
  if ('previewOnly' in plan && plan.previewOnly) {
    throw new Error('This plan is a preview. Plan again from the original sheets before writing.');
  }
  const blocking = plan.issues.find((issue) => issue.kind === 'cycle' || issue.kind === 'mapping'
    || issue.kind === 'extraction_conflict' || (issue.kind === 'extraction' && issue.row === undefined));
  if (blocking) throw new Error(`The plan cannot run: ${blocking.reason}`);
}

/**
 * Write the stages of a normalized plan, parents first. References are resolved
 * to parent primary keys through this run's rows, then through the parent
 * transport's `findByMatchKey`. A failed row does not stop the run; a fatal or
 * unconfirmed write does. Rows are not rolled back automatically.
 */
export async function executeWorkbookPlan(
  plan: NormalizedImportPlan,
  transportFor: (table: string) => ImportRunTransport,
  options: ExecuteWorkbookOptions = {}
): Promise<WorkbookExecutionResult> {
  const {
    runId = newRunId(), tables: tableOptions = {}, createMissingParents = false,
    parentTables = [], onProgress, ...writeOptions
  } = options;
  const {
    signal, maxRateLimitRetries = 5, baseBackoffMs = 500, maxBackoffMs = 30_000, sleep = delay,
    classifyError = defaultClassifyError, onRateLimitWait
  } = writeOptions;
  assertExecutable(plan);

  const references = plan.foreignKeys.map((edge): Reference => {
    const pairs = edge.compositeColumns?.length ? edge.compositeColumns : [edge];
    const from = pairs.map((pair) => pair.fromColumn);
    return {
      edge, from, to: pairs.map((pair) => pair.toColumn),
      column: edge.idColumn !== undefined ? edge.idColumn : from.length === 1 ? from[0] : null
    };
  });

  const stageNames = new Set(plan.stages.map((stage) => stage.targetTable));
  const externalNames = [...new Set(references.map(({ edge }) => edge.toTable))].filter((name) => !stageNames.has(name));
  const states = new Map<string, TableState>();
  const addState = (name: string, table: ImportTable | undefined) => states.set(name, {
    table,
    entry: { table: name, created: [], updated: [], unconfirmed: 0 },
    result: { table: name, total: 0, added: 0, updated: 0, skipped: 0, parentsCreated: 0, failures: [], notSent: 0 }
  });
  externalNames.forEach((name) => addState(name, parentTables.find((table) => table.name === name)));
  plan.stages.forEach((stage) => addState(stage.targetTable, stage.table));
  const transportOf = (name: string) => states.get(name)!.transport ??= transportFor(name);

  const parentKeys = new Map<string, ParentKeys[]>();
  const keysFor = ({ edge, to }: Reference) => {
    const known = parentKeys.get(edge.toTable) ?? [];
    parentKeys.set(edge.toTable, known);
    let keys = known.find((item) => JSON.stringify(item.columns) === JSON.stringify(to));
    if (!keys) known.push(keys = { columns: to, ids: new Map(), failed: new Set() });
    return keys;
  };
  references.forEach(keysFor);
  const keyOf = (table: string, columns: string[], values: unknown[]) => {
    const fields = states.get(table)!.table?.fields;
    return JSON.stringify(values.map((value, index) =>
      comparable(value, fields?.find((field) => field.name === columns[index]))));
  };

  let stopReason: string | null = null;
  let stopped = false;
  const halted = () => stopped || signal?.aborted;
  const stop = (reason: string | null) => {
    stopped = true;
    stopReason ??= reason;
  };
  const attempt = <T>(send: () => Promise<T>) => sendWithRetry(send, {
    maxRateLimitRetries, baseBackoffMs, maxBackoffMs, sleep, classifyError, onRateLimitWait, halted, signal
  });

  const foreignKeyProblems = new Set(plan.issues.filter((issue) => issue.kind === 'foreign_key')
    .map((issue) => JSON.stringify([issue.targetTable, issue.sheetName, issue.row, issue.reason])));

  /** The parent's id, null to keep the sheet value, or the reason the row cannot be written. */
  async function parentId(
    reference: Reference, values: unknown[], checked: boolean
  ): Promise<{ id: string | null } | { reason: string } | null> {
    const { edge, to } = reference;
    const parent = states.get(edge.toTable)!;
    const keys = keysFor(reference);
    const key = keyOf(edge.toTable, to, values);
    const cached = keys.ids.get(key);
    if (cached !== undefined) return { id: cached };
    const describe = `${edge.toTable} “${values.join(', ')}”`;
    const transport = transportOf(edge.toTable);
    const match = Object.fromEntries(to.map((column, index) => [column, values[index]]));
    const fail = (error: { kind: string; message: string }) => {
      if (error.kind === 'not_sent') {
        stop(null);
        return null;
      }
      if (error.kind !== 'row_error') stop(error.message);
      return { reason: `Could not link ${describe}: ${error.message}` };
    };
    const find = () => attempt(() => transport.findByMatchKey!(match));
    const remember = (id: string) => {
      keys.ids.set(key, id);
      return { id };
    };

    if (transport.findByMatchKey) {
      const found = await find();
      if (found.ok === false) return fail(found.error);
      if (found.value !== null) return remember(found.value);
    } else if (checked && to.length === 1 && primaryColumns(parent.table).has(to[0])) {
      return { id: null };
    }
    if (keys.failed.has(key)) return { reason: `The parent ${describe} was not imported.` };
    const create = createMissingParents === true
      || (Array.isArray(createMissingParents) && createMissingParents.includes(edge.toTable));
    if (!create) {
      if (!transport.findByMatchKey) return { reason: `Cannot look up ${describe} without findByMatchKey.` };
      return { reason: `No matching ${describe}.` };
    }
    const ownerValues = tableOptions[edge.toTable]?.ownerValues;
    const required = parent.table?.fields.find((field) => field.required && !to.includes(field.name)
      && !parent.table!.ownerFields.includes(field.name) && !Object.hasOwn(ownerValues ?? {}, field.name));
    if (required) return { reason: `Cannot create ${describe}: ${required.label} is required.` };

    const created = await attempt(() => transport.createOne({ ...match, ...ownerValues }));
    if (created.ok === false) {
      if (created.error.kind === 'unconfirmed') parent.entry.unconfirmed += 1;
      return fail(created.error);
    }
    parent.result.parentsCreated += 1;
    if (typeof created.value !== 'string' || !created.value) {
      parent.entry.unconfirmed += 1;
      stop('The transport did not return the id of a new row, so this import cannot be fully rolled back.');
      return null;
    }
    parent.entry.created.push(created.value);
    return remember(created.value);
  }

  /** Null when the run stopped before the row's references were resolved. */
  async function resolveRow(stage: TableImportStage, row: NormalizedRow): Promise<NormalizedRow | null> {
    const flagged = (reason: string) =>
      foreignKeyProblems.has(JSON.stringify([stage.targetTable, row.sourceSheet, row.row, reason]));
    const problems = row.problems.filter((problem) => !flagged(problem.reason));
    if (problems.length) return { ...row, problems };
    // References can share columns, so the row changes only after all of them are resolved.
    const kept = new Set<string>();
    const replaced = new Set<string>();
    const ids: Values = {};
    const keep = (columns: string[]) => columns.forEach((name) => kept.add(name));
    const reject = (column: string, reason: string): NormalizedRow => ({
      ...row, problems: [{ row: row.row, column, columnIndex: -1, value: '', reason }]
    });
    for (const reference of references) {
      const { edge, from, column } = reference;
      if (edge.fromTable !== stage.targetTable) continue;
      const cells = from.map((name) => Object.hasOwn(row.values, name) ? row.values[name] : undefined);
      if (!cells.every(present)) {
        if (column !== null && cells.some(present)) return reject(from[0], 'A value of this reference is missing.');
        if (column === null) keep(from);
        continue;
      }
      if (halted()) return null;
      const parent = await parentId(reference, cells, !row.problems.length);
      if (!parent) return null;
      if ('reason' in parent) return reject(from[0], parent.reason);
      // A null id means that the sheet value is already the parent's primary key.
      if (column === null || (parent.id === null && column === from[0])) {
        keep(from);
        continue;
      }
      const field = stage.table.fields.find((item) => item.name === column);
      const parentValue = parent.id ?? String(cells[0]);
      let id: unknown = parentValue;
      if (field && NUMERIC_KINDS.has(field.kind)) {
        const parsed = parseValue(field, parentValue, 'mdy');
        if (parsed.ok === false) {
          // The sheet's own number is the only value that the column can hold.
          if (column === from[0]) {
            keep(from);
            continue;
          }
          return reject(from[0], `${field.label} cannot hold the id of ${edge.toTable} “${cells.join(', ')}”.`);
        }
        id = parsed.value;
      }
      from.forEach((name) => replaced.add(name));
      ids[column] = id;
    }
    const values = { ...row.values };
    replaced.forEach((name) => {
      if (!kept.has(name)) delete values[name];
    });
    Object.assign(values, ids);
    return { ...row, values, problems: [] };
  }

  for (const { targetTable, values } of plan.rejectedRows) {
    for (const keys of parentKeys.get(targetTable) ?? []) {
      const cells = keys.columns.map((column) => values[column]);
      if (cells.every(present)) keys.failed.add(keyOf(targetTable, keys.columns, cells));
    }
  }

  for (const stage of plan.stages) {
    const { targetTable, table, rows } = stage;
    const { entry, result } = states.get(targetTable)!;
    result.total = rows.length;
    // Extraction rows that the planner dropped never reach the stage.
    const planned = new Set(rows.map((row) => JSON.stringify([row.sourceSheet, row.row])));
    for (const issue of plan.issues) {
      if (issue.targetTable !== targetTable || issue.row === undefined || (issue.kind !== 'row' && issue.kind !== 'extraction')) continue;
      const id = JSON.stringify([issue.sheetName, issue.row]);
      if (planned.has(id)) continue;
      planned.add(id);
      result.total += 1;
      result.failures.push({
        sourceSheet: issue.sheetName!, row: issue.row, column: issue.column ?? '', reason: issue.reason, cells: []
      });
    }

    for (const sourceSheet of new Set(rows.map((row) => row.sourceSheet))) {
      const group = rows.filter((row) => row.sourceSheet === sourceSheet);
      const originals = new Map<NormalizedRow, NormalizedRow>();
      const resolved: NormalizedRow[] = [];
      for (const row of group) {
        const next = halted() ? null : await resolveRow(stage, row);
        if (!next) break;
        resolved.push(next);
        originals.set(next, row);
      }
      const reached = new Set<NormalizedRow>();
      const remember = (id: string, row: PlannedRow) => {
        const original = originals.get(row as NormalizedRow)!;
        reached.add(original);
        for (const keys of parentKeys.get(targetTable) ?? []) {
          const cells = keys.columns.map((column) => original.values[column] ?? row.values[column]);
          if (cells.every(present)) keys.ids.set(keyOf(targetTable, keys.columns, cells), id);
        }
      };
      let notSent = group.length;
      if (resolved.length && !halted()) {
        const transport = transportOf(targetTable);
        const written = await writeRows(
          transport, table, resolved,
          { ...writeOptions, ...tableOptions[targetTable], onProgress: (progress) => onProgress?.(progress, targetTable) },
          runJournal(entry, transport, remember)
        );
        result.added += written.added;
        result.updated += written.updated;
        result.skipped += written.skipped;
        result.failures.push(...written.failures.map((failure) => ({ ...failure, sourceSheet })));
        notSent = group.length - written.added - written.updated - written.skipped - written.failures.length;
        if (written.stopReason !== null) stop(written.stopReason);
      }
      result.notSent += notSent;
      for (const keys of parentKeys.get(targetTable) ?? []) {
        for (const row of group) {
          const cells = keys.columns.map((column) => row.values[column]);
          if (!reached.has(row) && cells.every(present)) keys.failed.add(keyOf(targetTable, keys.columns, cells));
        }
      }
    }
  }

  const results = [...states.values()];
  return {
    outcome: signal?.aborted ? 'cancelled' : stopped ? 'stopped' : 'done',
    stopReason,
    tables: results.map(({ result }) => result)
      .filter((result) => stageNames.has(result.table) || result.parentsCreated),
    manifest: {
      runId,
      tables: results.map(({ entry }) => entry)
        .filter((entry) => entry.created.length || entry.updated.length || entry.unconfirmed)
    }
  };
}

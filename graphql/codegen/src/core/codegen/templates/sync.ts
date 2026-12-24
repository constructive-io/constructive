/**
 * Sync Helpers - Incremental pull, delete detection, column sync, and write retries
 *
 * This is the RUNTIME code that gets copied to generated output.
 * Provides table-agnostic helpers that sit on top of generated ORM models.
 *
 * NOTE: This file is read at codegen time and written to output.
 * Any changes here will affect all generated ORM clients.
 */

// ── changedSince ─────────────────────────────────────────────────────────────

/** The `findMany` arguments of one page: spread them next to the select. */
export type ChangedPage<Where> = {
  where: Where & { updatedAt?: { greaterThan: string } };
  orderBy: ['UPDATED_AT_ASC', 'ID_ASC'];
  first: number;
  offset: number;
};

export type ChangedSinceOptions<Where> = {
  /** ISO time: only rows whose `updated_at` is after it. Omit to read every row. */
  since?: string;
  /** Narrows the rows further. */
  where?: Where;
  pageSize?: number;
};

const DEFAULT_PAGE_SIZE = 200;

/** Reads the rows changed after `since`, oldest change first, page by page to the end. */
export async function changedSince<Row, Where extends object = object>(
  options: ChangedSinceOptions<Where>,
  fetchPage: (
    page: ChangedPage<Where>,
  ) => Promise<readonly Row[] | null | undefined>,
): Promise<Row[]> {
  const first = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const existingUpdatedAt = (
    options.where as { updatedAt?: Record<string, unknown> } | undefined
  )?.updatedAt;
  const where = {
    ...options.where,
    ...(options.since
      ? { updatedAt: { ...existingUpdatedAt, greaterThan: options.since } }
      : {}),
  } as ChangedPage<Where>['where'];
  const all: Row[] = [];
  for (;;) {
    const page =
      (await fetchPage({
        where,
        orderBy: ['UPDATED_AT_ASC', 'ID_ASC'],
        first,
        offset: all.length,
      })) ?? [];
    all.push(...page);
    if (page.length < first) return all;
  }
}

// ── missingIds ───────────────────────────────────────────────────────────────

/** The `findMany` arguments of one id-existence chunk: spread them next to `select: { id: true }`. */
export type MissingIdsPage<Where, Id = string> = {
  where: Where & { id: { in: Id[] } };
  first: number;
};

export type MissingIdsOptions<Where, Id = string> = {
  /** Locally known row ids to verify against the backend. */
  ids: readonly Id[];
  /** Narrows the rows further. */
  where?: Where;
  /** Maximum ids checked per query. Defaults to 200. */
  chunkSize?: number;
};

/**
 * Returns the subset of `options.ids` no longer returned by the backend,
 * preserving first-seen order without duplicates.
 *
 * A hard-deleted row does not appear in `changedSince`, so callers pair
 * `changedSince` with `missingIds` to detect rows deleted elsewhere.
 */
export async function missingIds<
  Id extends string | number = string,
  Where extends object = object,
>(
  options: MissingIdsOptions<Where, Id>,
  fetchPage: (
    page: MissingIdsPage<Where, Id>,
  ) => Promise<readonly { id: Id }[] | null | undefined>,
): Promise<Id[]> {
  const unique = [...new Set(options.ids)];
  if (unique.length === 0) return [];
  const chunkSize = options.chunkSize ?? DEFAULT_PAGE_SIZE;
  const existing = new Set<Id>();
  const existingId = (
    options.where as { id?: Record<string, unknown> } | undefined
  )?.id;
  for (let offset = 0; offset < unique.length; offset += chunkSize) {
    const chunk = unique.slice(offset, offset + chunkSize);
    const where = {
      ...options.where,
      id: { ...existingId, in: chunk },
    } as MissingIdsPage<Where, Id>['where'];
    const rows = (await fetchPage({ where, first: chunk.length })) ?? [];
    for (const row of rows) existing.add(row.id);
  }
  return unique.filter((id) => !existing.has(id));
}

// ── syncedColumns ────────────────────────────────────────────────────────────

export type SyncedColumn<Local, Patch, Row, Value> = {
  /** The value here, or undefined when there is none to send. */
  local(local: Local): Value | undefined;
  /** The columns that carry the value. */
  patch(value: Value): Patch;
  /** The value a listed row holds, or undefined when it holds none to adopt. */
  listed(row: Row): Value | undefined;
  /** `local` with a listed value. */
  adopt(local: Local, value: Value): Local;
  /** Whether a new row already holds the value, so creating one need not send it. */
  blank?(value: Value): boolean;
  /** Whether two values are the same state. Defaults to `Object.is`. */
  same?(a: Value, b: Value): boolean;
};

/** What a push carried, by column name. */
export type Sent = Readonly<Record<string, unknown>>;

type Columns<Local, Patch, Row> = Record<
  string,
  SyncedColumn<Local, Patch, Row, any>
>;

export type SyncedColumns<Local, Patch, Row, Name extends string> = {
  names: readonly Name[];
  /**
   * The patch a push sends and what it carries: the `pending` columns, or
   * every column with a value for a new row (`'all'`).
   */
  outgoing(
    local: Local,
    pending: readonly string[] | 'all',
  ): { patch: Patch; sent: Sent };
  /**
   * The columns still pending after a push that carried `sent`: those it did
   * not carry, and those that changed here while it was in flight.
   */
  owed(local: Local, pending: readonly string[], sent: Sent): Name[];
  /**
   * `local` with the listed value of one column, or undefined when it is
   * pending here, the row holds none, or it is already the value here.
   */
  adopt(
    local: Local,
    row: Row,
    name: Name,
    pending: readonly string[],
  ): Local | undefined;
  /** The value a listed row holds for one column. */
  listed(row: Row, name: Name): unknown;
};

/**
 * Declares the synced columns of a table once. Derives push patches,
 * post-push owed columns, and pull adoption with no cross-device clock checks.
 */
export function syncedColumns<Local, Patch extends object, Row>() {
  return <C extends Columns<Local, Patch, Row>>(
    columns: C,
  ): SyncedColumns<Local, Patch, Row, keyof C & string> => {
    type Name = keyof C & string;
    const names = Object.keys(columns) as Name[];
    const same = (name: Name, a: unknown, b: unknown) =>
      columns[name].same ? columns[name].same(a, b) : Object.is(a, b);
    return {
      names,
      outgoing(local, pending) {
        const patch = {} as Patch;
        const sent: Record<string, unknown> = {};
        for (const name of names) {
          if (pending !== 'all' && !pending.includes(name)) continue;
          const value = columns[name].local(local);
          if (value === undefined) continue;
          sent[name] = value;
          if (pending === 'all' && columns[name].blank?.(value)) continue;
          Object.assign(patch, columns[name].patch(value));
        }
        return { patch, sent };
      },
      owed(local, pending, sent) {
        return names.filter((name) => {
          if (!pending.includes(name)) return false;
          if (!(name in sent)) return true;
          const current = columns[name].local(local);
          return current === undefined || !same(name, current, sent[name]);
        });
      },
      adopt(local, row, name, pending) {
        if (pending.includes(name)) return undefined;
        const value = columns[name].listed(row);
        if (value === undefined) return undefined;
        const here = columns[name].local(local);
        if (here !== undefined && same(name, here, value)) return undefined;
        return columns[name].adopt(local, value);
      },
      listed: (row, name) => columns[name].listed(row),
    };
  };
}

// ── PendingWrites ────────────────────────────────────────────────────────────

export type PendingWritesOptions<Change> = {
  /** Combine a new change with the pending changes already queued for a key. */
  coalesce?: (pending: readonly Change[], next: Change) => Change[];
};

/**
 * Per-key ordered queue for writes that must be retried after transient
 * failures. Failed changes stay at the head of their key's queue so later
 * changes never overtake them, and `drain` replays them in FIFO order.
 */
export class PendingWrites<Change> {
  private items = new Map<string, Change[]>();
  private draining = new Map<string, Promise<void>>();
  private inFlight = new Map<string, Change>();
  private coalesce?: (pending: readonly Change[], next: Change) => Change[];

  constructor(options: PendingWritesOptions<Change> = {}) {
    this.coalesce = options.coalesce;
  }

  enqueue(key: string, change: Change): void {
    const current = this.items.get(key) ?? [];
    let next: Change[];
    if (this.coalesce) {
      if (
        current.length > 0 &&
        this.inFlight.has(key) &&
        this.inFlight.get(key) === current[0]
      ) {
        // Never coalesce into the head item that is currently in flight.
        next = [current[0], ...this.coalesce(current.slice(1), change)];
      } else {
        next = this.coalesce(current, change);
      }
    } else {
      next = [...current, change];
    }
    if (next.length > 0) this.items.set(key, next);
    else this.items.delete(key);
  }

  peek(key: string): readonly Change[] {
    return this.items.get(key) ?? [];
  }

  has(key: string): boolean {
    return (this.items.get(key)?.length ?? 0) > 0;
  }

  keys(): string[] {
    return [...this.items.keys()];
  }

  clear(key: string): void {
    this.items.delete(key);
  }

  /**
   * Drains pending changes for `key` in FIFO order.
   * Each change is removed only after `apply` resolves; if `apply` throws,
   * that change and any changes behind it remain pending and the error is
   * rethrown.
   */
  async drain(
    key: string,
    apply: (change: Change) => Promise<void>,
  ): Promise<void> {
    const previous = this.draining.get(key) ?? Promise.resolve();
    const run = previous
      .catch(() => {})
      .then(() => this.drainSerialized(key, apply));
    this.draining.set(key, run);
    try {
      await run;
    } finally {
      if (this.draining.get(key) === run) {
        this.draining.delete(key);
      }
    }
  }

  private async drainSerialized(
    key: string,
    apply: (change: Change) => Promise<void>,
  ): Promise<void> {
    for (;;) {
      const list = this.items.get(key);
      if (!list || list.length === 0) {
        this.items.delete(key);
        return;
      }
      const head = list[0];
      this.inFlight.set(key, head);
      try {
        await apply(head);
      } finally {
        if (this.inFlight.get(key) === head) {
          this.inFlight.delete(key);
        }
      }
      const latest = this.items.get(key);
      if (!latest || latest.length === 0) {
        this.items.delete(key);
        return;
      }
      if (latest[0] === head) {
        latest.shift();
        if (latest.length === 0) this.items.delete(key);
      }
    }
  }
}

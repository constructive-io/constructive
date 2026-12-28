import { normalizeType } from '@agentic-kit/db-tools/schema-model/normalize';
import { storedName } from '@agentic-kit/db-tools/schema-resolve';
import { waitForSchema, type WaitForSchemaOptions } from '@agentic-kit/db-tools/schema-settle';

import type { DeltaCall } from '../app-spec/delta-types';
import type { LiveMetaTable } from '../meta/live-meta';
import { columnNameOf, MetaIndex, normalizeKey } from '../meta/live-meta-index';

type ColumnDefinition = { type?: string; required?: boolean };
export type SchemaExpectation = { table: string; column?: string; present: boolean } & ColumnDefinition;

export type AppSchemaOptions = WaitForSchemaOptions & {
  /** Only calls from an already-approved build plan. Calls are run once, in order. */
  calls: readonly DeltaCall[];
  /** Expectations from earlier builds or separately provisioned tables. */
  expect?: readonly SchemaExpectation[];
  /** Execute one call, rejecting if it fails. */
  apply: (call: DeltaCall, signal?: AbortSignal) => Promise<void>;
  /** Install an initial curated blueprint, if this build needs one. */
  applyInitial?: (signal?: AbortSignal) => Promise<void>;
  /** Checkpoint the schema applied so far before proceeding or reporting a failure. */
  onApplied?: (
    outcome: { ok: true } | { ok: false; error: unknown }, signal?: AbortSignal
  ) => Promise<void>;
  readMeta: (signal?: AbortSignal) => Promise<LiveMetaTable[]>;
};

function missingSchemaChanges(
  tables: LiveMetaTable[],
  expected: readonly SchemaExpectation[]
): string[] {
  const meta = new MetaIndex(tables);
  return expected.flatMap(({ table, column, present, type, required }) => {
    const found = meta.find(table);
    const field = column === undefined ? undefined : found?.fields?.find(
      (field) => columnNameOf(field) === column
    );
    const visible = Boolean(column === undefined ? found : field);
    if (visible === present && (!present || (
      (type === undefined || normalizeType(field?.type?.pgType) === type) &&
      (required === undefined || (field?.isNotNull ?? field?.type?.isNotNull) === required)
    ))) return [];
    const name = column === undefined ? table : `${table}.${column}`;
    return [present ? name : `${name} removed`];
  });
}

/** Apply the schema phase and wait for the API used by codegen to expose the changes. */
export async function applyAppSchema({
  calls,
  expect = [],
  apply,
  applyInitial,
  onApplied,
  readMeta,
  ...wait
}: AppSchemaOptions): Promise<LiveMetaTable[]> {
  const expected = schemaExpectations(calls, expect);
  try {
    wait.signal?.throwIfAborted();
    await applyInitial?.(wait.signal);
    for (const call of calls) {
      wait.signal?.throwIfAborted();
      await apply(call, wait.signal);
    }
  } catch (error) {
    await onApplied?.({ ok: false, error }, wait.signal);
    throw error;
  }
  await onApplied?.({ ok: true }, wait.signal);
  const { snapshot, missing } = await waitForSchema(
    readMeta,
    (tables) => missingSchemaChanges(tables, expected),
    wait
  );
  if (missing.length) {
    throw new Error(`The API did not show these schema changes in time: ${missing.join(', ')}.`);
  }
  return snapshot;
}

export function schemaExpectations(
  calls: readonly DeltaCall[],
  existing: readonly SchemaExpectation[] = []
): SchemaExpectation[] {
  const changes = new Map<string, SchemaExpectation>();
  const keyOf = (table: string, column?: string) =>
    `${normalizeKey(table)}.${column ?? ''}`;
  const set = (table: string, present: boolean, column?: string, definition: ColumnDefinition = {}) => {
    const key = keyOf(table, column);
    const prior = changes.get(key);
    changes.set(key, {
      ...(present && prior?.present ? prior : {}),
      table, present, ...(column === undefined ? {} : { column }),
      ...definition
    });
  };
  const setNewColumn = (table: string, name: string) => set(table, true, storedName(name) ?? name);
  for (const { table, present, column, ...definition } of existing) set(table, present, column, definition);
  for (const call of calls) {
    switch (call.tool) {
    case 'provision_blueprint':
      for (const table of call.params.definition.tables) {
        set(table.table_name, true);
        for (const field of table.fields ?? []) setNewColumn(table.table_name, field.name);
      }
      for (const relation of call.params.definition.relations ?? []) {
        setNewColumn(relation.source_table, relation.field_name);
      }
      break;
    case 'create_field':
      setNewColumn(call.params.table_name, call.params.field_name);
      break;
    case 'update_field': {
      const { table_name: table, field_name: column, new_name: renamed, is_required: required } = call.params;
      if (renamed) {
        const prior = changes.get(keyOf(table, column));
        set(table, false, column);
        set(table, true, renamed, {
          ...(prior?.type === undefined ? {} : { type: prior.type }),
          ...(prior?.required === undefined ? {} : { required: prior.required })
        });
      }
      if (required !== undefined) set(table, true, renamed ?? column, { required });
      break;
    }
    case 'retype_field':
      set(call.params.table_name, true, call.params.field_name, { type: normalizeType(call.params.type) });
      break;
    case 'delete_field':
      set(call.params.table_name, false, call.params.field_name);
      break;
    case 'delete_table':
      for (const [key, expectation] of changes) {
        if (normalizeKey(expectation.table) === normalizeKey(call.params.table_name)) changes.delete(key);
      }
      set(call.params.table_name, false);
      break;
    case 'secure_table_provision':
      for (const field of call.params.fields ?? []) setNewColumn(call.params.table_name, field.name);
      for (const node of call.params.nodes ?? []) {
        if (typeof node !== 'string' && node.$type === 'DataStatusField') {
          const name = node.data?.field_name;
          if (typeof name === 'string') set(call.params.table_name, true, name);
        }
      }
      break;
    }
  }
  return [...changes.values()];
}

import { waitForSchema, type WaitForSchemaOptions } from '@agentic-kit/db-tools/schema-settle';

import type { DeltaCall } from '../app-spec/delta-types';
import type { LiveMetaTable } from '../meta/live-meta';
import { MetaIndex, normalizeKey } from '../meta/live-meta-index';

export type SchemaExpectation = { table: string; column?: string; present: boolean };

export type AppSchemaOptions = WaitForSchemaOptions & {
  /** Only calls from an already-approved build plan. Calls are run once, in order. */
  calls: readonly DeltaCall[];
  /** Expectations from earlier builds or separately provisioned tables. */
  expect?: readonly SchemaExpectation[];
  /** Execute one call, rejecting if it fails. */
  apply: (call: DeltaCall, signal?: AbortSignal) => Promise<void>;
  readMeta: (signal?: AbortSignal) => Promise<LiveMetaTable[]>;
};

/** Apply the schema phase and wait for the API used by codegen to expose the changes. */
export async function applyAppSchema({
  calls,
  expect = [],
  apply,
  readMeta,
  ...wait
}: AppSchemaOptions): Promise<LiveMetaTable[]> {
  const expected = schemaExpectations(calls, expect);
  for (const call of calls) {
    wait.signal?.throwIfAborted();
    await apply(call, wait.signal);
  }
  const { snapshot, missing } = await waitForSchema(readMeta, (tables) => {
    const meta = new MetaIndex(tables);
    return expected.flatMap(({ table, column, present }) => {
      const found = meta.find(table);
      const visible = column === undefined ? Boolean(found) : Boolean(found?.fields?.some(
        (field) => [field.name, field.columnName].some(
          (name) => name && normalizeKey(name) === normalizeKey(column)
        )
      ));
      if (visible === present) return [];
      const name = column === undefined ? table : `${table}.${column}`;
      return [present ? name : `${name} removed`];
    });
  }, wait);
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
  const set = (table: string, present: boolean, column?: string) => {
    const key = `${normalizeKey(table)}.${column === undefined ? '' : normalizeKey(column)}`;
    changes.set(key, { table, present, ...(column === undefined ? {} : { column }) });
  };
  for (const { table, present, column } of existing) set(table, present, column);
  for (const call of calls) {
    switch (call.tool) {
    case 'provision_blueprint':
      for (const table of call.params.definition.tables) {
        set(table.table_name, true);
        for (const field of table.fields ?? []) set(table.table_name, true, field.name);
      }
      for (const relation of call.params.definition.relations ?? []) {
        set(relation.source_table, true, relation.field_name);
      }
      break;
    case 'create_field':
      set(call.params.table_name, true, call.params.field_name);
      break;
    case 'update_field':
      if (call.params.new_name) {
        set(call.params.table_name, false, call.params.field_name);
        set(call.params.table_name, true, call.params.new_name);
      }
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
      for (const field of call.params.fields ?? []) set(call.params.table_name, true, field.name);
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

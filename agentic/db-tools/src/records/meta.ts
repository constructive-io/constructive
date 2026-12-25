import {
  assertMetaQuery,
  assessMetaCapabilities,
  buildMetaDocument,
  type GraphQLExecutor,
  META_CAPABILITY_INTROSPECTION_DOCUMENT,
  type MetaCapabilities,
  type MetaCapabilityIntrospectionQuery,
  MetaContractError,
  type MetaQuery,
  type MetaschemaField,
  type MetaschemaTable,
  metaTablesOf,
} from '@constructive-io/data';
import type { Table, TableInflection, TableQueryNames } from '@constructive-io/graphql-query/types/schema';
import { Kind, parse, print, visit } from 'graphql';

import type { GraphQLError, statusAdapter } from '../graphql-http';

export type RawField = MetaschemaField & { columnName?: string | null };
export type RawMetaTable = Omit<MetaschemaTable, 'fields'> & { fields?: Array<RawField | null> | null };

export class TenantGraphqlError extends Error {
  constructor(readonly errors: GraphQLError[]) {
    super(errors.map((error) => error.message).join('; '));
  }
}

export function tenantExecutor(adapter: ReturnType<typeof statusAdapter>): GraphQLExecutor {
  return async <T>(document: string, variables?: Record<string, unknown>): Promise<T> => {
    const result = await adapter.execute<T>(document, variables);
    if (!result.ok) throw new TenantGraphqlError(result.errors);
    return result.data;
  };
}

export async function probeTenantMeta(execute: GraphQLExecutor) {
  const probe = await execute<MetaCapabilityIntrospectionQuery>(String(META_CAPABILITY_INTROSPECTION_DOCUMENT));
  const { compatibility, capabilities } = assessMetaCapabilities(probe);
  return { probe, compatibility, capabilities };
}

export async function loadTenantTables(execute: GraphQLExecutor): Promise<RawMetaTable[]> {
  const { probe, compatibility, capabilities } = await probeTenantMeta(execute);
  if (compatibility.status !== 'compatible') throw new MetaContractError(compatibility);
  const meta = await execute<MetaQuery>(tenantMetaDocument(capabilities, probe?.metaField?.fields?.some((field) => field?.name === 'columnName')));
  assertMetaQuery(meta);
  return metaTablesOf(meta);
}

export function tenantMetaDocument(capabilities: MetaCapabilities, columnName = false): string {
  const document = String(buildMetaDocument(capabilities));
  if (!columnName) return document;
  // The published 0.11.1 capability builder does not yet select SQL column names.
  return print(visit(parse(document), {
    FragmentDefinition(fragment) {
      if (fragment.name.value !== 'ConstructiveMetaField' || fragment.selectionSet.selections.some(
        (selection) => selection.kind === Kind.FIELD && selection.name.value === 'columnName',
      )) return;
      return {
        ...fragment,
        selectionSet: {
          ...fragment.selectionSet,
          selections: [
            ...fragment.selectionSet.selections,
            { kind: Kind.FIELD, name: { kind: Kind.NAME, value: 'columnName' } },
          ],
        },
      };
    },
  }));
}

type RawInflection = RawMetaTable['inflection'];
type RawQuery = RawMetaTable['query'];

function convertInflection(inflection: RawInflection): TableInflection | undefined {
  if (!inflection) return undefined;
  const s = (key: keyof TableInflection): string => inflection[key] ?? '';
  const n = (key: keyof TableInflection): string | null => inflection[key] ?? null;
  return {
    allRows: s('allRows'),
    allRowsSimple: s('allRowsSimple'),
    conditionType: s('conditionType'),
    connection: s('connection'),
    createField: s('createField'),
    createInputType: s('createInputType'),
    createPayloadType: s('createPayloadType'),
    deleteByPrimaryKey: n('deleteByPrimaryKey'),
    deletePayloadType: s('deletePayloadType'),
    edge: s('edge'),
    edgeField: s('edgeField'),
    enumType: s('enumType'),
    filterType: n('filterType'),
    inputType: s('inputType'),
    orderByType: s('orderByType'),
    patchField: s('patchField'),
    patchType: n('patchType'),
    tableFieldName: s('tableFieldName'),
    tableType: s('tableType'),
    typeName: s('typeName'),
    updateByPrimaryKey: n('updateByPrimaryKey'),
    updatePayloadType: n('updatePayloadType'),
  };
}

function convertQuery(query: RawQuery | null | undefined): TableQueryNames | undefined {
  if (!query) return undefined;
  return {
    all: query.all ?? '',
    one: query.one ?? null,
    create: query.create ?? '',
    update: query.update ?? null,
    delete: query.delete ?? null,
  };
}

export function cleanTable(meta: RawMetaTable): Table {
  return {
    name: meta.name,
    inflection: convertInflection(meta.inflection),
    query: convertQuery(meta.query),
    fields: (meta.fields ?? [])
      .filter((f): f is RawField => Boolean(f))
      .map((field) => ({
        name: field.name,
        type: {
          gqlType: field.type.gqlType,
          isArray: field.type.isArray,
          modifier: field.type.modifier,
          pgAlias: field.type.pgAlias,
          pgType: field.type.pgType,
          subtype: field.type.subtype,
          typmod: field.type.typmod,
        },
        isNotNull: field.isNotNull ?? field.type.isNotNull ?? null,
        hasDefault: field.hasDefault ?? field.type.hasDefault ?? null,
      })),
    relations: { belongsTo: [], hasOne: [], hasMany: [], manyToMany: [] },
  };
}

function normalizeTableLookupKey(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function getTableLookupVariants(value: string | null | undefined): string[] {
  const normalized = normalizeTableLookupKey(value);
  if (!normalized) return [];
  const variants = new Set<string>([normalized]);
  if (normalized.endsWith('y')) {
    variants.add(`${normalized}s`);
    variants.add(`${normalized.slice(0, -1)}ies`);
  }
  if (normalized.endsWith('ies')) {
    variants.add(`${normalized.slice(0, -3)}y`);
  }
  if (/(s|x|z|ch|sh)$/.test(normalized)) variants.add(`${normalized}es`);
  if (normalized.endsWith('es')) variants.add(normalized.slice(0, -2));
  if (!normalized.endsWith('s')) variants.add(`${normalized}s`);
  if (normalized.endsWith('s')) variants.add(normalized.slice(0, -1));
  return [...variants].filter(Boolean);
}

// Resolve a user-supplied table name (snake_case singular or plural) against the
// PascalCase-singular `_meta` table names, tolerating pluralization differences.
// Every table's GraphQL names are indexed before any SQL name, so a GraphQL name always finds its own table.
export function findMetaTable(tables: RawMetaTable[], requested: string): RawMetaTable | undefined {
  const index = new Map<string, RawMetaTable>();
  const add = (table: RawMetaTable, keys: (string | null | undefined)[]) => {
    for (const key of keys) {
      for (const variant of getTableLookupVariants(key)) {
        if (!index.has(variant)) index.set(variant, table);
      }
    }
  };
  for (const table of tables) {
    add(table, [
      table.name,
      table.query?.all,
      table.query?.one,
      table.inflection?.tableType,
      table.inflection?.tableFieldName,
      table.inflection?.allRows,
    ]);
  }
  for (const table of tables) add(table, [table.tableName]);
  for (const variant of getTableLookupVariants(requested)) {
    const match = index.get(variant);
    if (match) return match;
  }
  return undefined;
}

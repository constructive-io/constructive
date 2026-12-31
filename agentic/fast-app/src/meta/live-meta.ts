import { probeTenantMeta, tenantMetaDocument } from '@agentic-kit/db-tools/records/meta';
import {
  assertMetaQuery,
  assessMetaCapabilities,
  META_CAPABILITY_INTROSPECTION_DOCUMENT,
  META_OPTIONAL_CAPABILITIES,
  type MetaCapabilityIntrospectionQuery,
  MetaContractError,
  type MetaQuery,
  metaTablesOf,
} from '@constructive-io/data';

export type GraphqlErrorLike = { message?: string; extensions?: Record<string, unknown>; path?: unknown };
export type GraphqlResult<T> = { data?: T; errors?: GraphqlErrorLike[] };
export type GraphqlExecute = (
  query: string,
  variables?: Record<string, unknown>,
) => Promise<GraphqlResult<unknown>>;

export type LiveMetaOperations = {
  all: string;
  // null = the operation does not exist on the live endpoint (not generated or
  // not permitted). Preserve it — callers read absence as a fact.
  one?: string | null;
  create?: string | null;
  update?: string | null;
  delete?: string | null;
};

export type LiveMetaField = {
  name: string;
  // The SQL column name; `name` is the GraphQL field.
  columnName?: string;
  isNotNull?: boolean;
  hasDefault?: boolean;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  description?: string | null;
  enumValues?: { name: string; values: string[] } | null;
  // The values a check constraint allows (a DataStatusField's set).
  allowedValues?: string[] | null;
  isRequiredOnCreate?: boolean | null;
  isWritableOnCreate?: boolean | null;
  isWritableOnUpdate?: boolean | null;
  file?: {
    kind: 'image' | 'upload' | 'attachment';
    isMultiple: boolean;
    filesType: string | null;
    bucketKey: string | null;
    isPublic: boolean | null;
  } | null;
  type?: {
    gqlType: string;
    isArray: boolean;
    pgType: string;
    subtype: string | null;
    isNotNull: boolean;
    hasDefault: boolean;
  };
};

type NamedRef = { name: string };

export type LiveMetaBelongsToRelation = {
  fieldName: string;
  isUnique: boolean;
  type: string;
  keys: NamedRef[];
  references: NamedRef;
};

export type LiveMetaHasRelation = {
  fieldName: string;
  isUnique: boolean;
  type: string;
  keys: NamedRef[];
  referencedBy: NamedRef;
};

export type LiveMetaManyToManyRelation = {
  fieldName: string;
  type: string;
  junctionTable: NamedRef;
  rightTable: NamedRef;
};

export type LiveMetaRelations = {
  belongsTo: LiveMetaBelongsToRelation[];
  has: LiveMetaHasRelation[];
  hasOne: LiveMetaHasRelation[];
  hasMany: LiveMetaHasRelation[];
  manyToMany: LiveMetaManyToManyRelation[];
};

export type LiveMetaConstraint = { name: string; fields: NamedRef[] };

export type LiveMetaConstraints = {
  primaryKey: LiveMetaConstraint | null;
  unique: LiveMetaConstraint[];
  foreignKey: Array<LiveMetaConstraint & { refTable: NamedRef; refFields: NamedRef[] }>;
};

export type LiveMetaScope = {
  scope: string;
  tier: string;
  keyColumn: string;
  entityTable: string;
  source: string;
};

export type LiveMetaTable = {
  name: string;
  // The SQL table name; `name` is the GraphQL type. Served since mid-October 2026.
  tableName?: string;
  schemaName?: string;
  query?: LiveMetaOperations;
  inflection?: Record<string, string>;
  fields?: LiveMetaField[];
  relations?: LiveMetaRelations;
  constraints?: LiveMetaConstraints;
  storage?: { isFilesTable: boolean; isBucketsTable: boolean } | null;
  search?: {
    hasUnifiedSearch: boolean;
    columns: Array<{ name: string; algorithm: string }>;
  } | null;
  i18n?: {
    translationTable: string;
    translatableFields: Array<{ name: string; type: string }>;
  } | null;
  realtime?: { subscriptionFieldName: string } | null;
  scope?: LiveMetaScope | null;
  // A table of two foreign keys that links two others (many-to-many).
  isJunction?: boolean;
};

/**
 * A table the platform's own modules own, not the app: the site, domain and route
 * tables the site-hosting overlay puts on the app API (`scope: database`). Their
 * rows belong to the platform's lifecycle, so the app gets no screens for them
 * and verify_app doesn't create rows in them.
 */
export function isPlatformTable(table: Pick<LiveMetaTable, 'scope'>): boolean {
  return table.scope?.scope === 'database';
}

export const META_TABLE_TYPE_NAME = 'MetaTable';
export const META_FIELD_TYPE_NAME = 'MetaField';
export const TYPE_FIELDS_QUERY = String(META_CAPABILITY_INTROSPECTION_DOCUMENT);

/** The `MetaTable` and `MetaField` field names a backend serves. */
export type MetaContract = { table: ReadonlySet<string>; field: ReadonlySet<string> };

export function createGraphqlExecute(endpoint: string, token?: string): GraphqlExecute {
  return async (query, variables) => {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(variables ? { query, variables } : { query }),
    });
    // GraphQL validation failures can ride on non-2xx statuses; a JSON body
    // with `errors` is still the more useful signal than the bare status.
    const body = (await response.json().catch((): GraphqlResult<unknown> | null => null)) as GraphqlResult<unknown> | null;
    if (!body) {
      throw new Error(`GraphQL request to ${endpoint} failed with HTTP ${response.status}.`);
    }
    return body;
  };
}

export function graphqlErrorText(errors: GraphqlErrorLike[]): string {
  return errors
    .map((e) => {
      const code = e.extensions?.code;
      return e.message || (typeof code === 'string' ? code : '');
    })
    .filter(Boolean)
    .join('; ');
}

function metaExecutor(execute: GraphqlExecute) {
  return async <T>(query: string, variables?: Record<string, unknown>): Promise<T> => {
    const result = await execute(query, variables);
    if (result.errors?.length) throw new Error(graphqlErrorText(result.errors));
    return result.data as T;
  };
}

export async function introspectMetaContract(execute: GraphqlExecute): Promise<MetaContract | null> {
  const { probe: data } = await probeTenantMeta(metaExecutor(execute));
  const names = (type: MetaCapabilityIntrospectionQuery['metaTable']) =>
    new Set((type?.fields ?? []).flatMap((field) => (field?.name ? [field.name] : [])));
  const table = names(data?.metaTable);
  return table.has('name') ? { table, field: names(data?.metaField) } : null;
}

export function buildLiveMetaQuery(
  availableFields: ReadonlySet<string>,
  fieldContract: ReadonlySet<string> = new Set(),
): string {
  const fields = (names: Iterable<string>) => Array.from(names, (name) => ({ name }));
  const { capabilities } = assessMetaCapabilities({
    metaTable: { name: META_TABLE_TYPE_NAME, fields: fields(availableFields) },
    metaField: { name: META_FIELD_TYPE_NAME, fields: fields(fieldContract) },
    metaFileField: fieldContract.has('file')
      ? { name: META_OPTIONAL_CAPABILITIES.metaFileField.typeName, fields: fields(META_OPTIONAL_CAPABILITIES.metaFileField.fields) }
      : undefined,
  });
  return tenantMetaDocument(capabilities, fieldContract.has('columnName'));
}

const metaQueryCache = new Map<string, Promise<string | null>>();

// Only the contract document is cached; metadata itself is read with the caller's bearer.
export function resolveLiveMetaQuery(endpoint: string, execute: GraphqlExecute): Promise<string | null> {
  const cached = metaQueryCache.get(endpoint);
  if (cached) return cached;
  const pending = probeTenantMeta(metaExecutor(execute))
    .then(({ probe, compatibility, capabilities }) => {
      if (compatibility.status === 'unavailable') return null;
      if (compatibility.status !== 'compatible') throw new MetaContractError(compatibility);
      return tenantMetaDocument(capabilities, probe?.metaField?.fields?.some((field) => field?.name === 'columnName'));
    })
    .catch((err: unknown) => {
      metaQueryCache.delete(endpoint);
      throw err;
    });
  metaQueryCache.set(endpoint, pending);
  return pending;
}

export function parseLiveMetaTables(data: unknown): LiveMetaTable[] {
  return metaTablesOf(data as MetaQuery) as unknown as LiveMetaTable[];
}

export async function fetchLiveMeta(endpoint: string, token?: string): Promise<LiveMetaTable[]> {
  const execute = createGraphqlExecute(endpoint, token);
  const query = await resolveLiveMetaQuery(endpoint, execute);
  if (!query) {
    throw new Error(
      `The endpoint ${endpoint} does not serve a Constructive \`_meta\` contract.`,
    );
  }
  const result = await execute(query);
  if (result.errors?.length) {
    throw new Error(graphqlErrorText(result.errors));
  }
  const meta = result.data as MetaQuery;
  assertMetaQuery(meta);
  return parseLiveMetaTables(meta);
}

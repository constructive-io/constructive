/**
 * GraphQL equivalent of export-meta.ts.
 * 
 * Fetches metadata from metaschema_public, routing_public,
 * apps_public, and metaschema_modules_public
 * via GraphQL queries instead of direct SQL, then uses the same csv-to-pg Parser to
 * generate SQL INSERT statements.
 */
import { type TableModel, TableModelError, type TableModelErrorCode } from '@constructive-io/data';
import { Parser } from 'csv-to-pg';
import { toSnakeCase } from 'inflekt';

import { projectCatalogApis } from './catalog-projection';
import { FieldType, getTimestampDefaultColumnsForTable, META_TABLE_CONFIG, META_TABLE_ORDER, TableConfig } from './export-utils';
import { GraphQLClient } from './graphql-client';
import {
  getGraphQLTypeName,
  graphqlRowToPostgresRow,
  intervalToPostgres,
  mapGraphQLTypeToFieldType
} from './graphql-naming';
import { lookupByGqlType } from './type-map';

export interface ExportGraphQLMetaParams {
  /** GraphQL client configured for the meta/services API endpoint */
  client: GraphQLClient;
  /** The database_id to filter by */
  database_id: string;
}

export type ExportGraphQLMetaResult = Record<string, string>;

/**
 * Result of dynamic field discovery from the table model.
 * Includes the field type map and metadata needed for value normalization.
 */
interface DynamicFieldsResult {
  /** Map of snake_case field name -> FieldType */
  fields: Record<string, FieldType>;
  /** Set of snake_case field names that are ENUM-typed (need lowercase normalization) */
  enumFields: Set<string>;
  /** Snake_case field name -> the column's GraphQL field name */
  columns: Record<string, string>;
}

/**
 * Discover fields dynamically from a table model and infer their `FieldType` via
 * `mapGraphQLTypeToFieldType`. Tracks ENUM fields separately so callers
 * can normalize their CONSTANT_CASE values back to lowercase.
 *
 * `typeOverrides` from the config are applied on top for special types
 * (image, upload, url) that cannot be inferred from the GraphQL type alone.
 */
const buildDynamicFields = (table: TableModel, tableConfig: TableConfig): DynamicFieldsResult => {
  const dynamicFields: Record<string, FieldType> = {};
  const enumFields = new Set<string>();
  const columns: Record<string, string> = {};
  for (const { name, readable, value } of table.columns) {
    if (!readable) continue;
    const snakeName = toSnakeCase(name);
    columns[snakeName] = name;
    // Track enum fields for lowercase normalization (custom inflector uppercases them)
    if (value.kind === 'enum') {
      enumFields.add(snakeName);
    }
    // Object-valued columns are only exported when PG_TYPE_MAP knows them (e.g. Interval),
    // so that their sub-selection can be converted back to a Postgres literal
    if (value.selection) {
      const mapEntry = lookupByGqlType(value.typeName);
      if (mapEntry && mapEntry.gqlKind !== 'SCALAR') {
        dynamicFields[snakeName] = mapEntry.fieldType;
      }
      continue;
    }
    dynamicFields[snakeName] = mapGraphQLTypeToFieldType(value.typeName, value.isArray);
  }

  // Apply type overrides (e.g., image, upload, url)
  if (tableConfig.typeOverrides) {
    for (const [fieldName, fieldType] of Object.entries(tableConfig.typeOverrides)) {
      if (dynamicFields[fieldName]) {
        dynamicFields[fieldName] = fieldType;
      }
    }
  }

  // Omit timestamptz columns whose default supplies the current time. Their
  // DDL DEFAULT will apply at deploy time, keeping generated INSERT rows
  // free of literal environment-specific timestamps.
  const timestampDefaultColumns = getTimestampDefaultColumnsForTable(tableConfig.schema, tableConfig.table);
  if (timestampDefaultColumns.length > 0) {
    tableConfig.columnDefaults = tableConfig.columnDefaults || {};
    for (const colName of timestampDefaultColumns) {
      if (dynamicFields[colName] === 'timestamptz') {
        delete dynamicFields[colName];
        enumFields.delete(colName);
        tableConfig.columnDefaults[colName] = '';
      }
    }
  }

  // Omit columns that are explicitly marked as columnDefaults — their DDL DEFAULT (e.g.
  // current_database()) will supply the correct value at deploy time, so the
  // exported INSERT must not hardcode an environment-specific literal.
  if (tableConfig.columnDefaults) {
    for (const colName of Object.keys(tableConfig.columnDefaults)) {
      delete dynamicFields[colName];
      enumFields.delete(colName);
    }
  }

  return { fields: dynamicFields, enumFields, columns };
};

/**
 * True when the API does not expose what a table's export needs: the table itself,
 * a list of its rows, or a filter on the column that scopes them to the database.
 */
const isUnexposed = (err: unknown): boolean => {
  const unexposed: TableModelErrorCode[] = ['TABLE_NOT_FOUND', 'OPERATION_UNAVAILABLE', 'FILTER_UNAVAILABLE'];
  return err instanceof TableModelError && unexposed.includes(err.code);
};

/**
 * Fetch metadata via GraphQL and generate SQL INSERT statements.
 * This is the GraphQL equivalent of exportMeta() in export-meta.ts.
 */
export const exportGraphQLMeta = async ({
  client,
  database_id
}: ExportGraphQLMetaParams): Promise<ExportGraphQLMetaResult> => {
  const sql: Record<string, string> = {};
  // Raw rows per key (post GraphQL→Postgres conversion), kept for derived
  // projections (see catalog plane derivation below).
  const rawRows: Record<string, Record<string, unknown>[]> = {};

  // Binding tables (hostname_bindings, route_bindings) carry no database_id;
  // tenant ownership flows through domain_id → routing_public.domains. Fetch
  // the tenant's domain ids once so those keys can be filtered by
  // domainId IN (...).
  let domainIds: string[] = [];
  if (META_TABLE_ORDER.some((k) => META_TABLE_CONFIG[k]?.filterViaDomainIds)) {
    const { schema, table } = META_TABLE_CONFIG['domains'];
    const domainRows = await client.fetchAllNodes<{ id: string }>(
      await client.describeTable(schema, getGraphQLTypeName(table)),
      { columns: ['id'], condition: { databaseId: database_id } }
    );
    domainIds = domainRows.map((r) => r.id);
  }

  const queryAndParse = async (key: string) => {
    const tableConfig = META_TABLE_CONFIG[key];
    if (!tableConfig) return;

    // Schema-qualified manifest keys (e.g. catalog_private.apis)
    // mark tables whose name collides with a table in another plane. GraphQL
    // type/query names are derived from the bare table name, so these cannot
    // be addressed unambiguously through the meta API in a mixed build.
    if (key.includes('.')) return;

    // The 'database' table is fetched by id, not by database_id
    const condition: Record<string, string | string[]> = key === 'database'
      ? { id: database_id }
      : tableConfig.filterViaDomainIds
        ? { domainId: domainIds }
        : { databaseId: database_id };

    try {
      const table = await client.describeTable(
        tableConfig.schema,
        tableConfig.gqlTypeName || getGraphQLTypeName(tableConfig.table)
      );

      // Build fields dynamically: either from hardcoded config or from the table model
      const { fields: configFields, enumFields, columns } = buildDynamicFields(table, tableConfig);
      if (Object.keys(configFields).length === 0) return;

      const rows = await client.fetchAllNodes(table, {
        columns: Object.keys(configFields).map((fieldName) => columns[fieldName]),
        condition
      });

      if (rows.length > 0) {
        // Convert camelCase GraphQL keys back to snake_case for the Parser
        // Also convert interval objects back to Postgres interval strings
        // and normalize enum values from CONSTANT_CASE back to lowercase
        const pgRows = rows.map(row => {
          const pgRow = graphqlRowToPostgresRow(row);
          for (const [fieldName, fieldType] of Object.entries(configFields)) {
            // Convert interval fields from {seconds, minutes, ...} objects to strings
            if (fieldType === 'interval' && pgRow[fieldName] && typeof pgRow[fieldName] === 'object') {
              pgRow[fieldName] = intervalToPostgres(pgRow[fieldName] as Record<string, number | null>);
            }
            // Truncate timestamptz to second precision for parity with SQL flow
            // PostGraphile's Datetime scalar preserves full millisecond precision,
            // but the pg driver + our SQL flow truncates to .000Z via Date rounding
            if (fieldType === 'timestamptz' && typeof pgRow[fieldName] === 'string') {
              const d = new Date(pgRow[fieldName] as string);
              if (!isNaN(d.getTime())) {
                pgRow[fieldName] = new Date(Math.floor(d.getTime() / 1000) * 1000).toISOString();
              }
            }
          }
          // Normalize enum values: custom inflector uppercases them to CONSTANT_CASE,
          // but PostgreSQL stores them in lowercase — convert back for parity with SQL flow
          for (const fieldName of enumFields) {
            if (typeof pgRow[fieldName] === 'string') {
              pgRow[fieldName] = (pgRow[fieldName] as string).toLowerCase();
            }
          }
          return pgRow;
        });

        // Filter fields to only those that exist in the returned data
        // This mirrors the dynamic field building in the SQL version
        const returnedKeys = new Set<string>();
        for (const row of pgRows) {
          for (const k of Object.keys(row)) {
            returnedKeys.add(k);
          }
        }

        const dynamicFields: Record<string, FieldType> = {};
        for (const [fieldName, fieldType] of Object.entries(configFields)) {
          if (returnedKeys.has(fieldName)) {
            dynamicFields[fieldName] = fieldType;
          }
        }

        if (Object.keys(dynamicFields).length === 0) return;

        rawRows[key] = pgRows;

        // Omit columnDefaults columns from row data so the Parser never sees them.
        // configFields already excludes them (via buildDynamicFieldsFromGraphQL),
        // so dynamicFields won't contain them either — but the pgRow data still does.
        if (tableConfig.columnDefaults) {
          for (const colName of Object.keys(tableConfig.columnDefaults)) {
            for (const row of pgRows) {
              delete row[colName];
            }
          }
        }

        const parser = new Parser({
          schema: tableConfig.schema,
          table: tableConfig.table,
          conflictDoNothing: tableConfig.conflictDoNothing,
          fields: dynamicFields
        });

        const parsed = await parser.parse(pgRows);
        if (parsed) {
          sql[key] = parsed;
        }
      }
    } catch (err: unknown) {
      // Skip unexposed tables silently, similar to how the SQL version
      // handles 42P01 (undefined_table)
      if (isUnexposed(err)) return;
      throw err;
    }
  };

  // Batch queries by schema group — independent HTTP requests run in parallel
  // within each group for significant speedup over sequential awaits.
  // Tables come from the generated manifest (see export-utils.ts); groups run
  // sequentially in manifest schema order.
  const keysBySchema = new Map<string, string[]>();
  for (const key of META_TABLE_ORDER) {
    const schema = META_TABLE_CONFIG[key].schema;
    if (!keysBySchema.has(schema)) keysBySchema.set(schema, []);
    keysBySchema.get(schema).push(key);
  }
  for (const keys of keysBySchema.values()) {
    await Promise.all(keys.map(key => queryAndParse(key)));
  }

  // Catalog plane projection: catalog_private.apis is trigger-derived from
  // routing_public.apis (catalog_private.tg_apis_catalog_sync). The sync
  // trigger is skipped during migration replay (session_replication_role),
  // and the catalog tables can't be queried through the meta API (bare-name
  // collisions with routing_public) — so the projection is materialized here.
  // Shared with the SQL flow (see catalog-projection.ts) for cross-flow parity.
  const apisRows = rawRows['apis'];
  if (sql['apis'] && apisRows?.length) {
    const parsed = await projectCatalogApis(apisRows);
    if (parsed) {
      sql['catalog_private.apis'] = parsed;
    }
  }

  return sql;
};

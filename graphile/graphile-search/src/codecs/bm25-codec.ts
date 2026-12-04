/**
 * Bm25CodecPlugin
 *
 * Teaches PostGraphile v5 how to handle the pg_textsearch `bm25query` type
 * and finds the BM25 indexes of each schema build.
 *
 * This plugin:
 * 1. Creates a codec for bm25query via gather.hooks.pgCodecs_findPgCodec
 * 2. Reads the BM25 indexes from the build's own introspection result
 *    (pg_index rows whose index class uses the `bm25` access method)
 * 3. Passes them to the schema build phase as `build.input.pgBm25Indexes`,
 *    so every build sees exactly the indexes of the catalog it introspected
 */

import 'graphile-build-pg';

import type { GraphileConfig } from 'graphile-config';
import sql from 'pg-sql2';

/**
 * Represents a discovered BM25 index in the database.
 */
export interface Bm25IndexInfo {
  /** Schema name (e.g. 'public') */
  schemaName: string;
  /** Table name (e.g. 'documents') */
  tableName: string;
  /** Column name (e.g. 'content') */
  columnName: string;
  /** Index name (e.g. 'docs_idx') — needed for to_bm25query() */
  indexName: string;
}

/** BM25 indexes of one pgService, keyed by "schemaName.tableName.columnName". */
export type Bm25IndexesByColumn = ReadonlyMap<string, Bm25IndexInfo>;

declare global {
  namespace GraphileBuild {
    interface BuildInput {
      /**
       * BM25 indexes found in this build's introspection, keyed by pgService
       * name. Set by Bm25CodecPlugin; read by the BM25 search adapter.
       */
      pgBm25Indexes?: ReadonlyMap<string, Bm25IndexesByColumn>;
    }
  }
}

/**
 * @deprecated Not read by graphile-search. Each schema build now reads its own
 * BM25 indexes from `build.input.pgBm25Indexes`. This Map only mirrors the
 * most recent gather in the process (concurrent builds overwrite it) and will
 * be removed in the next major version.
 *
 * Key: "schemaName.tableName.columnName"
 */
export const bm25IndexStore = new Map<string, Bm25IndexInfo>();

/**
 * @deprecated Not read by graphile-search. Whether the most recent gather in
 * the process found the `bm25` access method (pg_textsearch). Will be removed
 * in the next major version.
 */
export let bm25ExtensionDetected = false;

const BM25_ACCESS_METHOD = 'bm25';

type IntrospectionResults = Awaited<
  ReturnType<GraphileConfig.GatherHelpers['pgIntrospection']['getIntrospection']>
>;
type Introspection = IntrospectionResults[number]['introspection'];

/**
 * Find the BM25 indexes in an introspection result: indexes whose index class
 * uses the `bm25` access method, mapped to the table columns they cover.
 * Expression keys have no column and are skipped.
 */
function findBm25Indexes(introspection: Introspection): Map<string, Bm25IndexInfo> {
  const indexes = new Map<string, Bm25IndexInfo>();
  for (const index of introspection.indexes) {
    const indexClass = index.getIndexClass();
    if (indexClass?.getAccessMethod()?.amname !== BM25_ACCESS_METHOD) continue;

    const table = index.getClass();
    const schemaName = table?.getNamespace()?.nspname;
    if (!table || !schemaName) continue;

    for (const attribute of index.getKeys()) {
      if (!attribute) continue;
      indexes.set(`${schemaName}.${table.relname}.${attribute.attname}`, {
        schemaName,
        tableName: table.relname,
        columnName: attribute.attname,
        indexName: indexClass.relname,
      });
    }
  }
  return indexes;
}

/** Refresh the deprecated module-level view in one synchronous step. */
function updateDeprecatedStore(
  indexesByService: ReadonlyMap<string, Bm25IndexesByColumn>,
  extensionDetected: boolean
): void {
  bm25IndexStore.clear();
  for (const indexes of indexesByService.values()) {
    for (const [key, info] of indexes) bm25IndexStore.set(key, info);
  }
  bm25ExtensionDetected = extensionDetected;
}

export const Bm25CodecPlugin: GraphileConfig.Plugin = {
  name: 'Bm25CodecPlugin',
  version: '1.0.0',
  description: 'Registers a codec for the pg_textsearch bm25query type and finds BM25 indexes',

  gather: {
    hooks: {
      /**
       * Register the bm25query codec when detected during type introspection.
       */
      async pgCodecs_findPgCodec(info, event) {
        if (event.pgCodec) return;

        const { pgType: type, serviceName } = event;
        if (type.typname !== 'bm25query') return;

        const typeNamespace = await info.helpers.pgIntrospection.getNamespace(
          serviceName,
          type.typnamespace
        );
        if (!typeNamespace) return;

        const schemaName = typeNamespace.nspname;

        event.pgCodec = {
          name: 'bm25query',
          sqlType: sql.identifier(schemaName, 'bm25query'),

          // PG sends bm25query as text
          fromPg(value: string): string {
            return value;
          },

          // string -> bm25query text
          toPg(value: string): string {
            return value;
          },

          attributes: undefined,
          executor: null,
          extensions: {
            oid: type._id,
            pg: { serviceName, schemaName, name: 'bm25query' },
          },
        };
      },
    },

    /**
     * Collect the BM25 indexes of this build from its own introspection
     * result. Nothing is shared between builds and no extra query is run: if
     * introspection fails, the whole build fails as it does without BM25.
     */
    async main(output, info) {
      const results = await info.helpers.pgIntrospection.getIntrospection();
      const indexesByService = new Map<string, Bm25IndexesByColumn>();
      let extensionDetected = false;
      for (const { pgService, introspection } of results) {
        indexesByService.set(pgService.name ?? 'main', findBm25Indexes(introspection));
        if (introspection.am.some((am) => am.amname === BM25_ACCESS_METHOD)) {
          extensionDetected = true;
        }
      }
      output.pgBm25Indexes = indexesByService;
      updateDeprecatedStore(indexesByService, extensionDetected);
    },
  },

  schema: {
    hooks: {
      init: {
        before: ['PgCodecs'],
        callback(_, build) {
          const { setGraphQLTypeForPgCodec } = build;

          // Map bm25query codec to String for both input and output
          for (const codec of Object.values(build.input.pgRegistry.pgCodecs)) {
            if ((codec as any).name === 'bm25query') {
              setGraphQLTypeForPgCodec(
                codec as any,
                'input',
                build.graphql.GraphQLString.name
              );
              setGraphQLTypeForPgCodec(
                codec as any,
                'output',
                build.graphql.GraphQLString.name
              );
            }
          }

          return _;
        },
      },
    },
  },
};

export const Bm25CodecPreset: GraphileConfig.Preset = {
  plugins: [Bm25CodecPlugin],
};

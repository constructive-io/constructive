import { buildSchema, defaultPreset as graphileBuildDefaultPreset, gather } from 'graphile-build';
import { defaultPreset as graphileBuildPgDefaultPreset } from 'graphile-build-pg';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLSchema } from 'graphql';
import { isObjectType } from 'graphql';
import { join } from 'path';
import type { PgTestClient } from 'pgsql-test';
import { getConnections, seed } from 'pgsql-test';
import { makePgService } from 'postgraphile/adaptors/pg';

import { createBm25Adapter } from '../adapters/bm25';
import { Bm25CodecPlugin } from '../codecs/bm25-codec';
import { createUnifiedSearchPlugin } from '../plugin';

// The gather and schema phases of different builds can interleave in one
// process: the server builds handlers for several APIs at once. Each build
// must use the BM25 indexes of the catalog it introspected itself.
//
// The builds are split into graphile-build's `gather` and `buildSchema` to
// control that order, which is why this uses pgsql-test directly rather than
// graphile-test (whose getConnections builds the schema in one step).
describe('BM25 index discovery', () => {
  const clients: PgTestClient[] = [];
  const teardowns: Array<() => Promise<void>> = [];
  let withIndex: GraphileConfig.Preset;
  let withoutIndex: GraphileConfig.Preset;

  async function connect(sqlFile: string): Promise<GraphileConfig.Preset> {
    const connections = await getConnections({}, [seed.sqlfile([join(__dirname, 'sql', sqlFile)])]);
    clients.push(connections.pg);
    teardowns.push(connections.teardown);
    const pool = connections.manager.getPool(connections.pg.config);
    return {
      extends: [graphileBuildDefaultPreset, graphileBuildPgDefaultPreset],
      disablePlugins: ['NodePlugin'],
      plugins: [
        Bm25CodecPlugin,
        createUnifiedSearchPlugin({ adapters: [createBm25Adapter()] }),
      ],
      pgServices: [makePgService({ pool, schemas: ['app'] })],
    };
  }

  beforeAll(async () => {
    // Same table in both databases; only the first has a BM25 index on body.
    withIndex = await connect('docs-bm25.sql');
    withoutIndex = await connect('docs-no-bm25.sql');
  });

  beforeEach(async () => {
    for (const client of clients) await client.beforeEach();
  });

  afterEach(async () => {
    for (const client of clients) await client.afterEach();
  });

  afterAll(async () => {
    for (const teardown of teardowns) await teardown();
  });

  function bm25ScoreFields(schema: GraphQLSchema): string[] {
    const doc = schema.getType('Doc');
    if (!isObjectType(doc)) throw new Error('Doc type missing');
    return Object.keys(doc.getFields()).filter((name) => name.endsWith('Bm25Score'));
  }

  it('builds each schema from the BM25 indexes of its own introspection', async () => {
    const inputWithIndex = await gather(withIndex);
    // Another build gathers before the first one reaches its schema phase.
    const inputWithoutIndex = await gather(withoutIndex);

    // Only the bm25 index counts: the btree index on title is not a BM25 index.
    expect(bm25ScoreFields(buildSchema(withIndex, inputWithIndex))).toEqual(['bodyBm25Score']);
    expect(bm25ScoreFields(buildSchema(withoutIndex, inputWithoutIndex))).toEqual([]);
  });
});

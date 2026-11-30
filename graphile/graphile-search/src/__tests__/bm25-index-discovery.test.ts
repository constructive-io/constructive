import { buildSchema, defaultPreset as graphileBuildDefaultPreset, gather } from 'graphile-build';
import { defaultPreset as graphileBuildPgDefaultPreset } from 'graphile-build-pg';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLSchema } from 'graphql';
import { isObjectType } from 'graphql';
import { join } from 'path';
import type { Pool } from 'pg';
import { getConnections, seed } from 'pgsql-test';
import { makePgService } from 'postgraphile/adaptors/pg';

import { createBm25Adapter } from '../adapters/bm25';
import { Bm25CodecPlugin } from '../codecs/bm25-codec';
import { createUnifiedSearchPlugin } from '../plugin';

// The gather and schema phases of different builds can interleave in one
// process: the server builds handlers for several APIs at once. Each build
// must use the BM25 indexes of the catalog it introspected itself.
describe('BM25 index discovery', () => {
  let teardown: () => Promise<void>;
  let pool: Pool;
  let preset: GraphileConfig.Preset;

  beforeAll(async () => {
    const connections = await getConnections({}, [
      seed.sqlfile([join(__dirname, 'sql', 'docs-bm25.sql')]),
    ]);
    teardown = connections.teardown;
    pool = connections.manager.getPool(connections.pg.config);
    preset = {
      extends: [graphileBuildDefaultPreset, graphileBuildPgDefaultPreset],
      disablePlugins: ['NodePlugin'],
      plugins: [
        Bm25CodecPlugin,
        createUnifiedSearchPlugin({ adapters: [createBm25Adapter()] }),
      ],
      pgServices: [makePgService({ pool, schemas: ['app'] })],
    };
  });

  afterAll(async () => {
    await teardown?.();
  });

  function bm25ScoreFields(schema: GraphQLSchema): string[] {
    const doc = schema.getType('Doc');
    if (!isObjectType(doc)) throw new Error('Doc type missing');
    return Object.keys(doc.getFields()).filter((name) => name.endsWith('Bm25Score'));
  }

  it('builds each schema from the BM25 indexes of its own introspection', async () => {
    const withIndex = await gather(preset);
    await pool.query('DROP INDEX app.docs_body_bm25');
    const withoutIndex = await gather(preset);

    // The first build reaches its schema phase only after the second gather.
    // Only the bm25 index counts: the btree index on title is not a BM25 index.
    expect(bm25ScoreFields(buildSchema(preset, withIndex))).toEqual(['bodyBm25Score']);
    expect(bm25ScoreFields(buildSchema(preset, withoutIndex))).toEqual([]);
  });
});

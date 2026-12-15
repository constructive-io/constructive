import type { GraphileConfig } from 'graphile-config';
import type { GraphQLQueryFnObj } from 'graphile-test';
import { getConnectionsObject, seed } from 'graphile-test';

import { ConnectionFilterPreset } from '../src';

const SCHEMA = 'domain_filter_test';

const EnableAllFilterColumnsPlugin: GraphileConfig.Plugin = {
  name: 'EnableAllFilterColumnsPlugin',
  version: '1.0.0',
  schema: {
    entityBehavior: {
      pgCodecAttribute: {
        inferred: {
          after: ['postInferred'],
          provides: ['enableAllFilters'],
          callback(behavior: any) {
            return [behavior, 'filterBy'];
          },
        },
      },
    },
  },
};

describe('Pattern-matching filters on CHECK-constrained domains', () => {
  let teardown: () => Promise<void>;
  let query: GraphQLQueryFnObj;

  beforeAll(async () => {
    const connections = await getConnectionsObject(
      {
        schemas: [SCHEMA],
        preset: {
          extends: [ConnectionFilterPreset()],
          plugins: [EnableAllFilterColumnsPlugin],
        },
        useRoot: true,
      },
      [
        seed.fn(async ({ pg }) => {
          await pg.query(`
            CREATE EXTENSION IF NOT EXISTS citext;
            CREATE SCHEMA ${SCHEMA};

            CREATE DOMAIN ${SCHEMA}.email AS citext CHECK (value ~ '@');
            COMMENT ON DOMAIN ${SCHEMA}.email IS '@name constructiveInternalTypeEmail';

            CREATE DOMAIN ${SCHEMA}.url AS text CHECK (value ~ E'^https?://[^\\\\s]+$');
            COMMENT ON DOMAIN ${SCHEMA}.url IS '@name constructiveInternalTypeUrl';

            CREATE DOMAIN ${SCHEMA}.origin AS text CHECK (value ~ E'^(https?://[^/\\\\s]+|constructive://app)$');
            COMMENT ON DOMAIN ${SCHEMA}.origin IS '@name constructiveInternalTypeOrigin';

            CREATE DOMAIN ${SCHEMA}.hostname AS text CHECK (value ~ E'^[^\\\\s]+$');
            COMMENT ON DOMAIN ${SCHEMA}.hostname IS '@name constructiveInternalTypeHostname';

            CREATE TABLE ${SCHEMA}.partners (
              id serial PRIMARY KEY,
              email ${SCHEMA}.email NOT NULL,
              website ${SCHEMA}.url NOT NULL,
              origin ${SCHEMA}.origin NOT NULL,
              host ${SCHEMA}.hostname NOT NULL
            );

            INSERT INTO ${SCHEMA}.partners (email, website, origin, host) VALUES
              ('Ada@Example.com', 'https://example.com/ada.pdf', 'https://ada.example.com', 'ada.example.com'),
              ('grace@hopper.org', 'https://hopper.org/bio', 'https://hopper.org', 'hopper.org');
          `);
        }),
      ]
    );
    teardown = connections.teardown;
    query = connections.query;
  });

  afterAll(async () => {
    if (teardown) await teardown();
  });

  it('supports substring, prefix, suffix, and like filters without tripping domain CHECK constraints', async () => {
    const cases: Array<{ where: Record<string, unknown>; expected: string[] }> = [
      { where: { email: { includesInsensitive: 'ada' } }, expected: ['Ada@Example.com'] },
      { where: { email: { startsWithInsensitive: 'ada' } }, expected: ['Ada@Example.com'] },
      { where: { email: { endsWithInsensitive: 'hopper.org' } }, expected: ['grace@hopper.org'] },
      { where: { email: { equalToInsensitive: 'ada@example.com' } }, expected: ['Ada@Example.com'] },
      { where: { website: { includesInsensitive: 'example' } }, expected: ['Ada@Example.com'] },
      { where: { website: { endsWith: '.pdf' } }, expected: ['Ada@Example.com'] },
      { where: { origin: { includesInsensitive: 'hopper' } }, expected: ['grace@hopper.org'] },
      { where: { host: { includesInsensitive: 'ada lovelace' } }, expected: [] },
      { where: { website: { likeInsensitive: '%hopper%' } }, expected: ['grace@hopper.org'] },
    ];

    for (const { where, expected } of cases) {
      const res = await query<{ allPartners: { nodes: Array<{ email: string }> } }>({
        query: `
          query FilterPartners($where: PartnerFilter) {
            allPartners(where: $where) {
              nodes { email }
            }
          }
        `,
        variables: { where },
      });
      expect(res.errors).toBeUndefined();
      expect(res.data?.allPartners.nodes.map((n) => n.email)).toEqual(expected);
    }
  });
});

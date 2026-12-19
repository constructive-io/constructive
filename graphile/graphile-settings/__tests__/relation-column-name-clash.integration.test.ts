import type { GraphQLQueryFnObj } from 'graphile-test';
import { getConnectionsObject, seed } from 'graphile-test';

import { ConstructivePreset } from '../src/presets/constructive-preset';

jest.setTimeout(120000);

// A table may have a column named like a table that points at it: deals.notes
// beside notes.deal_id, or tasks.owner beside tasks.owner_id. Each pair used to
// give one type two fields of the same name, which stopped the whole API from
// building. The column keeps its name and the relation takes its long one.
const clashSchema = `
  CREATE SCHEMA name_clash;

  CREATE TABLE name_clash.owners (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL
  );
  CREATE TABLE name_clash.deals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    notes text,
    owner text,
    owner_id uuid REFERENCES name_clash.owners (id)
  );
  CREATE TABLE name_clash.notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    content text NOT NULL,
    deal_id uuid REFERENCES name_clash.deals (id)
  );
  CREATE INDEX ON name_clash.deals (owner_id);
  CREATE INDEX ON name_clash.notes (deal_id);

  INSERT INTO name_clash.owners (id, name)
    VALUES ('00000000-0000-0000-0000-000000000001', 'Ada');
  INSERT INTO name_clash.deals (id, name, notes, owner, owner_id)
    VALUES ('00000000-0000-0000-0000-000000000002', 'Seed round', 'call back', 'ada@example.com',
            '00000000-0000-0000-0000-000000000001');
  INSERT INTO name_clash.notes (content, deal_id)
    VALUES ('met at the event', '00000000-0000-0000-0000-000000000002');
`;

describe('a column named like a relation', () => {
  let teardown: () => Promise<void>;
  let query: GraphQLQueryFnObj;

  beforeAll(async () => {
    const connections = await getConnectionsObject(
      {
        schemas: ['name_clash'],
        preset: { extends: [ConstructivePreset] },
        useRoot: true
      },
      [
        seed.fn(async ({ pg }) => {
          await pg.query(clashSchema);
        })
      ]
    );
    teardown = connections.teardown;
    query = connections.query;
  });

  afterAll(async () => {
    await teardown?.();
  });

  it('reads the column and the relation under different names', async () => {
    const result = await query({
      query: `{
        deals {
          nodes {
            notes
            owner
            notesByDealId { nodes { content } }
            ownerByOwnerId { name }
          }
        }
      }`
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      deals: {
        nodes: [
          {
            notes: 'call back',
            owner: 'ada@example.com',
            notesByDealId: { nodes: [{ content: 'met at the event' }] },
            ownerByOwnerId: { name: 'Ada' }
          }
        ]
      }
    });
  });

  it('filters by the column and by the relation', async () => {
    const result = await query({
      query: `{
        deals(where: {
          notes: { equalTo: "call back" }
          notesByDealId: { some: { content: { equalTo: "met at the event" } } }
        }) {
          nodes { name }
        }
      }`
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ deals: { nodes: [{ name: 'Seed round' }] } });
  });
});

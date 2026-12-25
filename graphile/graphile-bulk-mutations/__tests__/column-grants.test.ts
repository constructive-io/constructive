import type { GraphQLQueryFnObj } from 'graphile-test';
import { getConnectionsObject, seed } from 'graphile-test';
import { join } from 'path';

import { BulkMutationPreset } from '../src';

let db: Awaited<ReturnType<typeof getConnectionsObject>>['db'];
let teardown: () => Promise<void>;
let query: GraphQLQueryFnObj;

beforeAll(async () => {
  const connections = await getConnectionsObject(
    { schemas: ['bulk_grants'], preset: { extends: [BulkMutationPreset()] } },
    [seed.sqlfile([join(__dirname, '../sql/column-grants-seed.sql')])]
  );
  db = connections.db;
  teardown = connections.teardown;
  query = connections.query;
}, 60_000);

afterAll(async () => {
  if (teardown) await teardown();
});

beforeEach(async () => {
  await db.beforeEach();
  db.setContext({ role: 'authenticated' });
});
afterEach(() => db.afterEach());

const insert = (values: string) =>
  query<{ bulkCreateNotes: { affectedCount: number; returning: { title: string }[] } }>({
    query: `mutation { bulkCreateNotes(input: { values: [${values}] }) { affectedCount returning { title } } }`
  });

it('leaves a column that may not be inserted out of the row input', async () => {
  const result = await query<{ __type: { inputFields: { name: string }[] } }>({
    query: '{ __type(name: "NoteBulkCreateItem") { inputFields { name } } }'
  });
  const names = result.data?.__type.inputFields.map((f) => f.name);
  expect(names).toContain('title');
  expect(names).not.toContain('locked');
});

it('inserts when some columns have no INSERT or SELECT grant', async () => {
  const result = await insert('{ title: "a" }, { title: "b", body: "text" }');
  expect(result.errors).toBeUndefined();
  expect(result.data?.bulkCreateNotes.affectedCount).toBe(2);
  expect(result.data?.bulkCreateNotes.returning.map((r) => r.title).sort()).toEqual(['a', 'b']);
});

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

const upsert = (values: string, updateColumns?: string[]) => {
  const cols = updateColumns ? `, updateColumns: [${updateColumns.join(', ')}]` : '';
  return query<{
    bulkUpsertNotes: {
      affectedCount: number;
      returning: { email: string | null; title: string; body: string | null }[];
    };
  }>({
    query: `mutation {
      bulkUpsertNotes(input: {
        values: [${values}]
        onConflict: { constraint: NOTES_EMAIL_KEY${cols} }
      }) {
        affectedCount
        returning { email title body }
      }
    }`
  });
};

it('leaves a column that may not be inserted out of the row inputs', async () => {
  for (const typeName of ['NoteBulkCreateItem', 'NoteBulkUpsertItem']) {
    const result = await query<{ __type: { inputFields: { name: string }[] } }>({
      query: `{ __type(name: "${typeName}") { inputFields { name } } }`
    });
    const names = result.data?.__type.inputFields.map((f) => f.name);
    expect(names).toContain('title');
    expect(names).not.toContain('locked');
  }
});

it('leaves a column that may not be updated out of the upsert column enum', async () => {
  const result = await query<{ __type: { enumValues: { name: string }[] } }>({
    query: '{ __type(name: "NoteColumn") { enumValues { name } } }'
  });
  const names = result.data?.__type.enumValues.map((v) => v.name);
  expect(names).toContain('TITLE');
  expect(names).not.toContain('LOCKED');
});

it('inserts when some columns have no INSERT or SELECT grant', async () => {
  const result = await insert('{ title: "a" }, { title: "b", body: "text" }');
  expect(result.errors).toBeUndefined();
  expect(result.data?.bulkCreateNotes.affectedCount).toBe(2);
  expect(result.data?.bulkCreateNotes.returning.map((r) => r.title).sort()).toEqual(['a', 'b']);
});

it('upserts when some columns have no INSERT, UPDATE, or SELECT grant', async () => {
  const seedResult = await insert(
    '{ email: "a@example.com", title: "old", body: "keep me" }'
  );
  expect(seedResult.errors).toBeUndefined();

  const result = await upsert(
    '{ email: "a@example.com", title: "updated", body: "not updatable" }, { email: "b@example.com", title: "new", body: "fresh" }'
  );
  expect(result.errors).toBeUndefined();
  expect(result.data?.bulkUpsertNotes.affectedCount).toBe(2);
  const rows = [...(result.data?.bulkUpsertNotes.returning ?? [])].sort((a, b) =>
    (a.email ?? '').localeCompare(b.email ?? '')
  );
  expect(rows).toEqual([
    { email: 'a@example.com', title: 'updated', body: 'keep me' },
    { email: 'b@example.com', title: 'new', body: 'fresh' }
  ]);
});

const notes = async () => {
  const result = await query<{ allNotes: { nodes: { email: string; title: string; note: string | null }[] } }>({
    query: '{ allNotes(orderBy: EMAIL_ASC) { nodes { email title note } } }'
  });
  return result.data?.allNotes.nodes;
};

it('keeps a column that a row omits while another row provides it', async () => {
  await insert('{ email: "a@example.com", title: "v1", note: "keep me" }');

  const result = await upsert(
    '{ email: "a@example.com", title: "v2" }, { email: "b@example.com", title: "new", note: "fresh" }, { email: "c@example.com", title: "bare" }'
  );
  expect(result.errors).toBeUndefined();
  expect(result.data?.bulkUpsertNotes.affectedCount).toBe(3);
  expect(await notes()).toEqual([
    { email: 'a@example.com', title: 'v2', note: 'keep me' },
    { email: 'b@example.com', title: 'new', note: 'fresh' },
    { email: 'c@example.com', title: 'bare', note: null }
  ]);
});

it('writes nothing when a later row of a mixed-shape upsert fails', async () => {
  await insert('{ email: "a@example.com", title: "v1" }');

  const result = await upsert(
    '{ email: "a@example.com", title: "v2" }, { email: "b@example.com", title: "x", note: "1" }, { email: "b@example.com", title: "y", note: "2" }'
  );
  expect(result.errors?.[0]?.message).toMatch(/cannot affect row a second time/);
  expect(await notes()).toEqual([{ email: 'a@example.com', title: 'v1', note: null }]);
});

it('respects explicit updateColumns on granted columns', async () => {
  await insert('{ email: "a@example.com", title: "v1", body: "orig" }');
  const result = await upsert(
    '{ email: "a@example.com", title: "v2" }',
    ['TITLE']
  );
  expect(result.errors).toBeUndefined();
  expect(result.data?.bulkUpsertNotes.returning).toEqual([
    { email: 'a@example.com', title: 'v2', body: 'orig' }
  ]);
});

it('rejects explicit updateColumns on a column without UPDATE grant', async () => {
  await insert('{ email: "a@example.com", title: "v1", body: "orig" }');
  const result = await upsert(
    '{ email: "a@example.com", title: "v2", body: "tampered" }',
    ['BODY']
  );
  expect(result.errors).toBeDefined();
  expect(result.errors?.[0]?.message).toMatch(/permission denied/i);
});

it('rejects explicit updateColumns on a secret column with no grants', async () => {
  await insert('{ email: "a@example.com", title: "v1" }');
  const result = await upsert(
    '{ email: "a@example.com", title: "v2" }',
    ['SECRET']
  );
  expect(result.errors).toBeDefined();
  expect(result.errors?.[0]?.message).toMatch(/permission denied/i);
});

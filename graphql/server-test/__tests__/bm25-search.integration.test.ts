/**
 * BM25 search through the server
 *
 * The server builds every handler with scoped introspection. These tests check
 * that a pg_textsearch BM25 index is found on that path, from the handler's own
 * introspection result, and that the BM25 filter and score work end to end.
 */

import path from 'path';
import type { PgTestClient } from 'pgsql-test';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(60000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const bm25SeedRoot = path.join(__dirname, '..', '__fixtures__', 'seed', 'bm25-seed');

describe('BM25 search — server integration', () => {
  let db: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;

  const postGraphQL = (query: string, variables?: Record<string, unknown>) =>
    request.post('/graphql').send({ query, variables });

  beforeAll(async () => {
    ({ db, request, teardown } = await getConnections(
      {
        schemas: ['bm25_public'],
        authRole: 'anonymous',
        server: {
          useRouting: false,
          api: { isPublic: false }
        }
      },
      [
        seed.sqlfile([
          path.join(sharedSeedRoot, 'base', 'setup.sql'),
          path.join(bm25SeedRoot, 'schema.sql')
        ])
      ]
    ));
  });

  beforeEach(async () => {
    await db.beforeEach();
  });

  afterEach(async () => {
    await db.afterEach();
  });

  afterAll(async () => {
    if (teardown) {
      await teardown();
    }
  });

  it('exposes a BM25 score only for the column with a BM25 index', async () => {
    const res = await postGraphQL('{ __type(name: "Note") { fields { name } } }');

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const fields: string[] = res.body.data.__type.fields.map(
      (field: { name: string }) => field.name
    );
    expect(fields.filter((name) => name.endsWith('Bm25Score'))).toEqual(['bodyBm25Score']);
  });

  it('filters and orders rows by the BM25 index', async () => {
    const res = await postGraphQL(
      `query ($text: String!) {
        notes(where: { bm25Body: { query: $text } }, orderBy: BODY_BM25_SCORE_ASC) {
          nodes { title bodyBm25Score }
        }
      }`,
      { text: 'keyword relevance' }
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const nodes: Array<{ title: string; bodyBm25Score: number }> = res.body.data.notes.nodes;
    expect(nodes.map((node) => node.title).sort()).toEqual(['Postgres search', 'Ranking']);
    for (const node of nodes) {
      expect(node.bodyBm25Score).toBeLessThan(0);
    }
    // BODY_BM25_SCORE_ASC: the best match (most negative score) comes first.
    const scores = nodes.map((node) => node.bodyBm25Score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
  });
});

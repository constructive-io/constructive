/**
 * `artifact(kind)` on a files table tagged @hasArtifacts, against PostgreSQL.
 */
import { getConnections, type GraphQLResponse, seed } from 'graphile-test';
import { join } from 'path';
import type { PgTestClient } from 'pgsql-test';

import { createFileArtifactPlugin } from '../src/file-artifact-field';

type Artifact = { status: string; content: string | null; langCode: string } | null;
type FileNode = { key: string } & Record<string, Artifact>;

const DOG = 'a-dog.png';
const SHEET = 'b-sheet.xlsx';
const EMPTY = 'c-empty.bin';

describe('file artifact(kind) field', () => {
  let db: PgTestClient;
  let teardown: () => Promise<void>;
  let query: <T>(query: string, variables?: Record<string, unknown>) => Promise<GraphQLResponse<T>>;

  beforeAll(async () => {
    const connections = await getConnections(
      {
        schemas: ['artifact_test'],
        preset: { plugins: [createFileArtifactPlugin()] },
        authRole: 'authenticated',
      },
      [seed.sqlfile([join(__dirname, 'file-artifact-field.sql')])],
    );
    db = connections.db;
    teardown = connections.teardown;
    query = connections.query as typeof query;
  });

  afterAll(async () => {
    await teardown();
  });

  beforeEach(async () => {
    await db.beforeEach();
    db.setContext({ role: 'authenticated' });
  });
  afterEach(() => db.afterEach());

  const readFiles = async (selection: string, variables: Record<string, unknown> = {}, params = '') => {
    const result = await query<{ allFiles: { nodes: FileNode[] } }>(
      `query ${params} { allFiles { nodes { key ${selection} } } }`,
      variables,
    );
    expect(result.errors).toBeUndefined();
    return Object.fromEntries(result.data!.allFiles.nodes.map((node) => [node.key, node]));
  };

  it('returns each file its own artifact of the kind, and null when it has none', async () => {
    const files = await readFiles(
      'artifact(kind: $kind) { status content langCode }',
      { kind: 'description' },
      '($kind: String!)',
    );
    expect(files[DOG].artifact).toEqual({ status: 'ready', content: 'A dog', langCode: 'english' });
    expect(files[SHEET].artifact).toEqual({ status: 'ready', content: 'A sheet', langCode: 'english' });
    expect(files[EMPTY].artifact).toBeNull();
  });

  it('selects by language and by name, several kinds in one request', async () => {
    const files = await readFiles(`
      french: artifact(kind: "description", langCode: "french") { content }
      german: artifact(kind: "description", langCode: "german") { content }
      costs: artifact(kind: "table_schema", name: "Costs") { content }
      unnamed: artifact(kind: "table_schema") { content }
    `);
    expect(files[DOG].french).toEqual({ content: 'Un chien' });
    expect(files[DOG].german).toBeNull();
    expect(files[SHEET].costs).toEqual({ content: 'costs' });
    expect(files[SHEET].unnamed).toBeNull();
  });

  it('returns a planned artifact with its status', async () => {
    const files = await readFiles('artifact(kind: "ocr") { status content }');
    expect(files[DOG].artifact).toEqual({ status: 'pending', content: null });
  });

  it('reads under the reader\'s RLS', async () => {
    const files = await readFiles('artifact(kind: "summary") { content }');
    expect(files[DOG].artifact).toBeNull();
  });

  it('is absent from a table without @hasArtifacts', async () => {
    const result = await query<{ __type: { fields: { name: string }[] } }>(
      '{ __type(name: "Note") { fields { name } } }',
    );
    expect(result.data!.__type.fields.map((field) => field.name)).not.toContain('artifact');
  });
});

import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { approvalId, createConstructiveGatePolicy, type GateReadiness, recordApproval } from '@agentic-kit/harness';
import { z } from 'zod';

import { constructiveGateDeps } from '../src/gate';
import { configureHost, type ToolsHost } from '../src/host';
import { servedTools } from '../src/tools';
import { deleteRecordsTool } from '../src/tools/delete-records';
import { listRecordsTool } from '../src/tools/list-records';
import { DATABASE_ID, type FakeBackend, type GraphQLAnswer, projectAnswer, startFakeBackend, tenantMetaAnswer, testEndpointHost, writeBinding, writeEndpointsFile } from './fake-backend';
import { suggests } from './follow-up';

const field = (name: string, columnName: string, extra: Record<string, unknown> = {}) => ({
  name,
  columnName,
  type: { gqlType: name === 'id' || name.endsWith('Id') ? 'UUID' : 'String', isArray: false },
  ...extra,
});

const appTable = (name: string, tableName: string, all: string, fields: ReturnType<typeof field>[]) => ({
  name,
  tableName,
  query: { all, one: name.toLowerCase(), create: `create${name}`, update: `update${name}`, delete: `delete${name}` },
  inflection: { tableType: name },
  fields: [field('id', 'id', { isPrimaryKey: true }), ...fields],
});

// The app's own API: contacts and notes point at companies.
const BASE_TABLES = [
  appTable('Company', 'companies', 'companies', [field('name', 'name')]),
  appTable('Contact', 'contacts', 'contacts', [field('name', 'name'), field('companyId', 'company_id')]),
  appTable('Note', 'notes', 'notes', [field('body', 'body'), field('companyId', 'company_id'), field('contactId', 'contact_id')]),
  appTable('Deal', 'deals', 'deals', [field('name', 'name'), field('stage', 'stage')]),
];

// The metaschema, as the account reads it: a contact keeps its company (restrict), and a note goes with it (cascade).
const fk = (tableId: string, deleteAction: string, fieldIds = ['f-company'], refTableId = 't-companies') =>
  ({ id: `fk-${tableId}-${fieldIds.join('-')}`, tableId, fieldIds, refTableId, refFieldIds: ['f-id'], deleteAction, updateAction: 'a' });
const BASE_MODEL: Record<string, unknown[]> = {
  databases: [{ id: DATABASE_ID, hash: 'h' }],
  tables: ['companies', 'contacts', 'notes', 'deals'].map((name) => ({ id: `t-${name}`, name, category: 'APP' })),
  fields: [
    { id: 'f-company', name: 'company_id', tableId: 't-contacts' },
    { id: 'f-entity', name: 'entity_id', tableId: 't-contacts' },
    { id: 'f-contact', name: 'contact_id', tableId: 't-notes' },
    { id: 'f-id', name: 'id', tableId: 't-companies' },
  ],
  primaryKeyConstraints: [],
  uniqueConstraints: [],
  checkConstraints: [],
  foreignKeyConstraints: [fk('t-contacts', 'r'), fk('t-notes', 'c')],
  policies: [],
  embeddingChunks: [],
};
let MODEL: Record<string, unknown[]>;

let TABLES: typeof BASE_TABLES;
let rows: Record<string, Record<string, unknown>[]>;

const rootField = (query: string) => query.match(/\{\s*(\w+)/)?.[1] ?? '';

function matches(row: Record<string, unknown>, where: Record<string, Record<string, unknown>> | undefined): boolean {
  return Object.entries(where ?? {}).every(([name, test]) =>
    'equalTo' in test ? row[name] === test.equalTo : 'in' in test ? (test.in as unknown[]).includes(row[name]) : row[name] == null);
}

// The backend answers a delete of this row with a 503, so the delete may have been applied.
const UNANSWERED = 'c-unanswered';

function appBackend(query: string, variables: Record<string, unknown>): GraphQLAnswer {
  // The liveness probe resolution runs before any tool: this app serves its schema.
  if (/^\s*\{\s*__typename\s*\}/.test(query)) return { data: { __typename: 'Query' } };
  const meta = tenantMetaAnswer(query, TABLES);
  if (meta) return meta;
  const root = rootField(query);
  if (/^mutation/.test(query.trim())) {
    if ((variables.input as { id: unknown }).id === UNANSWERED) return { status: 503, errors: [{ message: 'Service Unavailable' }] };
    const table = TABLES.find((candidate) => candidate.query.delete === root)!;
    const list = rows[table.tableName];
    const at = list.findIndex((row) => row.id === (variables.input as { id: unknown }).id);
    // The server's answer to a delete that matched no row this account may delete: gone, or kept from it by a policy.
    if (at < 0) return { data: null, errors: [{ message: 'Not found.', path: [root], extensions: { code: 'NOT_FOUND', class: 'public' } }] };
    list.splice(at, 1);
    return { data: { [root]: { clientMutationId: null } } };
  }
  const table = TABLES.find((candidate) => candidate.query.all === root);
  if (!table) return { data: null, errors: [{ message: `Cannot query field "${root}" on type "Query".` }] };
  const found = rows[table.tableName].filter((row) => matches(row, variables.where as never));
  return { data: { [root]: { totalCount: found.length, nodes: found.slice(0, variables.first as number) } } };
}

let cwd: string;
let backend: FakeBackend;

const host = (extra: Partial<ToolsHost> = {}): ToolsHost => ({
  ...testEndpointHost(),
  account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
  backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
  previewToken: async () => ({ accessToken: 'app-user-token', userId: 'U1' }),
  ...extra,
});

beforeEach(async () => {
  MODEL = structuredClone(BASE_MODEL);
  TABLES = structuredClone(BASE_TABLES);
  rows = {
    companies: [{ id: 'k1', name: 'Acme' }],
    contacts: [{ id: 'c1', name: 'Ada', companyId: 'k1' }, { id: 'c2', name: 'Bo', companyId: 'k1' }],
    notes: [],
    deals: [],
    people: [],
  };
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-delete-records-'));
  writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb' } });
  backend = await startFakeBackend(({ host: to, query, variables }) => {
    const project = projectAnswer(query, 'ME');
    if (project) return project;
    if (to.startsWith('api-mydb.')) return appBackend(query, variables);
    const root = rootField(query);
    return { data: { [root]: { nodes: MODEL[root] ?? [] } } };
  });
  writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
  configureHost(host());
});
afterEach(async () => {
  rmSync(cwd, { recursive: true, force: true });
  await backend.close();
});

const appRequests = () => backend.requests.filter((request) => request.host.startsWith('api-mydb.') && !/ConstructiveMeta|__typename/.test(request.query));
const precondition = (tables: Record<string, unknown>[]) => constructiveGateDeps().precondition('delete_records', { tables }, cwd);
const ready = (readiness: GateReadiness) => {
  if (readiness.kind !== 'ready') throw new Error(`blocked: ${readiness.failure.message}`);
  return readiness;
};

describe('delete_records resolution', () => {
  it('orders the tables so a row goes before the rows it points at, names the keys between them, and counts what it does to rows the call leaves out', async () => {
    rows.notes = [{ id: 'n1', body: 'Call back', companyId: 'k1' }];
    const { target, preview } = ready(await precondition([{ table_name: 'companies', all: true }, { table_name: 'contacts', all: true }]));

    expect(target).toMatchObject({ rows: [{ tableName: 'contacts', keys: ['c1', 'c2'] }, { tableName: 'companies', keys: ['k1'] }] });
    expect(preview).toMatchObject({
      kind: 'delete-records',
      tables: [{ tableName: 'contacts', count: 2 }, { tableName: 'companies', count: 1 }],
      effects: ['Also deletes 1 notes row that points at the companies you delete.'],
      links: [{ parent: 'companies', child: 'contacts', effect: 'restrict' }],
    });
  });

  it('says nothing about a search chunk table the backend keeps for a listed table', async () => {
    MODEL.tables.push({ id: 't-companies_chunks', name: 'companies_chunks', category: 'APP' });
    MODEL.foreignKeyConstraints.push(fk('t-companies_chunks', 'c'));
    MODEL.embeddingChunks = [{ id: 'ec-1', tableId: 't-companies', chunksTableId: 't-companies_chunks' }];
    rows.notes = [{ id: 'n1', body: 'Call back', companyId: 'k1' }];

    const { preview } = ready(await precondition([{ table_name: 'companies', all: true }, { table_name: 'contacts', all: true }]));

    expect(preview).toMatchObject({ effects: ['Also deletes 1 notes row that points at the companies you delete.'] });
  });

  it('gives one line for each table, kind of effect and table it points at, with only the columns the keys clear', async () => {
    // The backend's scoped key: (company_id, entity_id) references companies, and a delete sets only company_id to null.
    MODEL.foreignKeyConstraints = [fk('t-contacts', 'n'), { ...fk('t-contacts', 'n', ['f-company', 'f-entity']), deleteSetFieldIds: ['f-company'] }];

    const { preview } = ready(await precondition([{ table_name: 'companies', all: true }]));

    expect(preview).toMatchObject({ effects: ['Clears company_id on 2 contacts rows that point at the companies you delete.'] });
  });

  it('counts the rows of a named table that point at the rows it deletes but are not selected', async () => {
    MODEL.foreignKeyConstraints = [fk('t-contacts', 'c')];

    const { preview } = ready(await precondition([{ table_name: 'companies', rows: ['k1'] }, { table_name: 'contacts', rows: ['c1'] }]));

    expect(preview).toMatchObject({ effects: ['Also deletes 1 contacts row that points at the companies you delete.'] });
  });

  it('follows a cascade through a table the call does not name', async () => {
    MODEL.foreignKeyConstraints = [fk('t-contacts', 'c'), fk('t-notes', 'c', ['f-contact'], 't-contacts')];
    rows.notes = [{ id: 'n1', body: 'Call back', contactId: 'c1' }];

    const { preview } = ready(await precondition([{ table_name: 'companies', all: true }]));

    expect(preview).toMatchObject({
      effects: ['Also deletes 2 contacts rows that point at the companies you delete.', 'Also deletes 1 notes row that points at the contacts you delete.'],
    });
  });

  it('counts the rows of a table with no single-column key, and says the rows that point at those are not counted', async () => {
    TABLES.push({
      ...appTable('Membership', 'memberships', 'memberships', []),
      fields: [field('companyId', 'company_id', { isPrimaryKey: true }), field('userId', 'user_id', { isPrimaryKey: true })],
    });
    rows.memberships = [{ companyId: 'k1', userId: 'u1' }, { companyId: 'k1', userId: 'u2' }];
    MODEL.tables.push({ id: 't-memberships', name: 'memberships', category: 'APP' }, { id: 't-membership_logs', name: 'membership_logs', category: 'APP' });
    MODEL.fields.push({ id: 'f-member-company', name: 'company_id', tableId: 't-memberships' });
    MODEL.foreignKeyConstraints = [fk('t-memberships', 'c', ['f-member-company']), { ...fk('t-membership_logs', 'c', []), refTableId: 't-memberships' }];

    const { preview } = ready(await precondition([{ table_name: 'companies', all: true }]));

    expect(preview).toMatchObject({
      effects: ['Also deletes 2 memberships rows that point at the companies you delete, and the rows that point at those go too, not counted.'],
    });
  });

  it('counts the rows whose key points at a unique column of the deleted rows that is not their primary key', async () => {
    TABLES.find((table) => table.tableName === 'companies')!.fields.push(field('code', 'code'));
    TABLES.find((table) => table.tableName === 'contacts')!.fields.push(field('companyCode', 'company_code'));
    rows.companies = [{ id: 'k1', name: 'Acme', code: 'ACME' }];
    rows.contacts = [{ id: 'c1', name: 'Ada', companyCode: 'ACME' }, { id: 'c2', name: 'Bo', companyCode: 'OTHER' }];
    MODEL.fields.push({ id: 'f-code', name: 'code', tableId: 't-companies' }, { id: 'f-company-code', name: 'company_code', tableId: 't-contacts' });
    MODEL.foreignKeyConstraints = [{ ...fk('t-contacts', 'c', ['f-company-code']), refFieldIds: ['f-code'] }];

    const { preview } = ready(await precondition([{ table_name: 'companies', rows: ['k1'] }]));

    expect(preview).toMatchObject({ effects: ['Also deletes 1 contacts row that points at the companies you delete.'] });
  });

  it('counts the rows a set-default key changes', async () => {
    MODEL.foreignKeyConstraints = [fk('t-contacts', 'd')];

    const { preview } = ready(await precondition([{ table_name: 'companies', all: true }]));

    expect(preview).toMatchObject({ effects: ['Sets company_id to its default on 2 contacts rows that point at the companies you delete.'] });
  });

  it('does not count a table with no single-column key that has two keys to the deleted table', async () => {
    TABLES.push({
      ...appTable('Pairing', 'pairings', 'pairings', []),
      fields: [field('sourceId', 'source_id', { isPrimaryKey: true }), field('targetId', 'target_id', { isPrimaryKey: true })],
    });
    rows.pairings = [{ sourceId: 'k1', targetId: 'k9' }, { sourceId: 'k9', targetId: 'k1' }];
    MODEL.tables.push({ id: 't-pairings', name: 'pairings', category: 'APP' });
    MODEL.fields.push({ id: 'f-source', name: 'source_id', tableId: 't-pairings' }, { id: 'f-target', name: 'target_id', tableId: 't-pairings' });
    MODEL.foreignKeyConstraints = [fk('t-pairings', 'c', ['f-source']), fk('t-pairings', 'c', ['f-target'])];

    const { preview } = ready(await precondition([{ table_name: 'companies', all: true }]));

    expect(preview).toMatchObject({ effects: ['Deleting companies may also change the pairings rows that point at them (not counted).'] });
  });

  it('takes the sample rows the build seeded that are still there, and notes a table with none left', async () => {
    configureHost(host({ seededRows: async () => ({ deals: ['d1', 'd2', null], companies: [] }) }));
    rows.deals = [{ id: 'd1', name: 'Arcadia' }, { id: 'd3', name: 'Added by hand' }];

    const { target, notes } = ready(await precondition([{ table_name: 'deals', sample: true }, { table_name: 'companies', sample: true }]));

    expect(target).toMatchObject({ rows: [{ tableName: 'deals', keys: ['d1'] }] });
    expect(notes).toEqual(['companies has no sample rows left.']);
  });

  it('refuses a where column that is not there, with the nearest column, before it reads any row', async () => {
    const result = await deleteRecordsTool.execute({ tables: [{ table_name: 'deals', where: { stag: 'won' } }] }, { cwd });

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: 'The where of deals names "stag", which is not a column of deals: use "stage".' });
    expect(appRequests()).toEqual([]);
  });

  it('shows the rows on the card under their column names, as records list and where name them', async () => {
    const key = field('rowId', 'row_id', { isPrimaryKey: true, type: { gqlType: 'UUID', isArray: false } });
    TABLES.push({ ...appTable('Person', 'people', 'people', []), fields: [key, field('fullName', 'full_name')] } as never);
    MODEL.tables.push({ id: 't-people', name: 'people', category: 'APP' });
    rows.people = [{ rowId: 'p1', fullName: 'Ada Lovelace' }];

    const { preview } = ready(await precondition([{ table_name: 'people', all: true }]));

    expect(preview).toMatchObject({ tables: [{ tableName: 'people', keyName: 'row_id', keys: ['p1'], rows: [{ row_id: 'p1', full_name: 'Ada Lovelace' }] }] });
  });

  it('refuses more than 500 rows over all the tables', async () => {
    rows.companies = Array.from({ length: 300 }, (_, index) => ({ id: `k${index}`, name: `Company ${index}` }));
    rows.contacts = Array.from({ length: 201 }, (_, index) => ({ id: `c${index}`, name: `Contact ${index}` }));

    const readiness = await precondition([{ table_name: 'companies', all: true }, { table_name: 'contacts', all: true }]);

    expect(readiness).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', message: expect.stringMatching(/^The call selects 501 rows in all, more than the 500 one call deletes: narrow it/) } });
  });
});

describe('delete_records', () => {
  it('deletes nothing without an approved target, as when the approval expired', async () => {
    const result = await deleteRecordsTool.execute({ tables: [{ table_name: 'contacts', all: true }] }, { cwd, toolCallId: 'tc-expired' });

    expect(result.failure).toMatchObject({
      message: 'This delete has no approval (it may have expired), so nothing was deleted. Ask again to see the rows and approve them.',
    });
    expect(rows.contacts.map((row) => row.id)).toEqual(['c1', 'c2']);
  });

  it('says the delete may have been applied, and gives the read of the rows it tried to delete as its step, when the answer to the delete is lost', async () => {
    rows.contacts = [{ id: UNANSWERED, name: 'Cy', companyId: 'k1' }];
    const tables = [{ table_name: 'contacts', all: true as const }];
    const { target } = ready(await precondition(tables));

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved: target });

    expect(result.failure?.message).toMatch(/^The delete from contacts may have been applied: /);
    expect(result.failure?.calls).toEqual([suggests('list_records', { table_name: 'contacts', rows: [UNANSWERED] })]);
  });

  it('says a row the backend found nothing to delete for may be gone, or may not be one this account can delete', async () => {
    const tables = [{ table_name: 'contacts', all: true as const }];
    const { target } = ready(await precondition(tables));
    // After the card was approved, c2 went, or a policy now keeps it from this account.
    rows.contacts = rows.contacts.filter((row) => row.id !== 'c2');

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved: target });

    expect(result.failure).toMatchObject({ code: 'partial' });
    expect(result.details.tables).toEqual([{
      tableName: 'contacts',
      deleted: 1,
      failed: [{ key: 'c2', message: 'The backend answered without the deleted row, so it does not exist, or this account may not delete it.' }],
    }]);
  });

  it('says no row was changed when the backend found nothing to delete for any row', async () => {
    const tables = [{ table_name: 'contacts', rows: ['c2'] }];
    const { target } = ready(await precondition(tables));
    rows.contacts = [];

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved: target });

    expect(result.failure).toMatchObject({
      code: 'no-rows-changed',
      message: 'Failed to delete rows from contacts: no row was changed, because it does not exist or this account may not change it.',
    });
  });

  it('deletes from the table the card named, when another table goes by that name on the app API', async () => {
    // people's API collection is called contacts; contacts' own collection is called contactRows.
    TABLES.unshift(appTable('Person', 'people', 'contacts', [field('name', 'name')]));
    TABLES.find((table) => table.tableName === 'contacts')!.query.all = 'contactRows';
    rows.people = [{ id: 'c1', name: 'Same key, other table' }];
    const tables = [{ table_name: 'contact_rows', all: true as const }];
    const { target } = ready(await precondition(tables));
    const approved = target;

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved });

    expect(result.failure).toBeUndefined();
    expect(rows.contacts).toEqual([]);
    expect(rows.people.map((row) => row.id)).toEqual(['c1']);
  });

  it('deletes nothing when the rows it would delete reach rows of a table the person kept', async () => {
    MODEL.foreignKeyConstraints = [fk('t-contacts', 'c')];
    const tables = [{ table_name: 'companies', all: true as const }, { table_name: 'contacts', all: true as const }];
    const { target } = ready(await precondition(tables));
    if (target.kind !== 'database') throw new Error('not a database target');
    const approved = { ...target, rows: target.rows!.filter((entry) => entry.tableName === 'companies') };

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved });

    expect(result.failure).toMatchObject({
      code: 'conflict',
      message: "You kept contacts, but 2 contacts rows point at companies you'd delete, and deleting companies deletes them too. Approve again with contacts ticked, or keep companies too.",
    });
    expect(rows.companies.map((row) => row.id)).toEqual(['k1']);
    expect(rows.contacts.map((row) => row.id)).toEqual(['c1', 'c2']);
  });

  it('deletes nothing when there are too many related rows to check that a table the person kept stays untouched', async () => {
    MODEL.foreignKeyConstraints = [fk('t-contacts', 'c'), fk('t-notes', 'c', ['f-contact'], 't-contacts')];
    rows.contacts = Array.from({ length: 502 }, (_, index) => ({ id: `c${index}`, name: `Contact ${index}`, companyId: 'k1' }));
    rows.notes = [{ id: 'n1', body: 'Call back', contactId: 'c0' }];
    const tables = [{ table_name: 'companies', all: true as const }, { table_name: 'notes', all: true as const }];
    const { target } = ready(await precondition(tables));
    if (target.kind !== 'database') throw new Error('not a database target');
    const approved = { ...target, rows: target.rows!.filter((entry) => entry.tableName === 'companies') };

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved });

    expect(result.failure).toMatchObject({
      code: 'conflict',
      message: 'Nothing was deleted: there are too many related rows to check that notes stays untouched. Delete in smaller steps, or tick notes.',
    });
    expect(rows.companies.map((row) => row.id)).toEqual(['k1']);
  });

  it('deletes the rows a host approved through the gate, only of the tables the person kept', async () => {
    const tool = servedTools.deleteRecordsTool;
    const event = { toolName: tool.name, toolCallId: 'tc-2', input: { tables: [{ table_name: 'companies', all: true }, { table_name: 'contacts', all: true }] } };
    const policy = createConstructiveGatePolicy(constructiveGateDeps());
    const decision = await policy.resolvePrompt(event, cwd);
    if (decision.kind !== 'ask') throw new Error('expected a card');
    recordApproval(event.toolCallId, cwd, { id: approvalId({ action: tool.name, input: decision.input, cwd, plan: decision.prompt }), gate: policy, tables: ['contacts'] });

    const result = await tool.execute(tool.parameters.parse(event.input), { cwd, toolCallId: event.toolCallId });

    expect(result.failure).toBeUndefined();
    expect(rows.contacts).toEqual([]);
    expect(rows.companies.map((row) => row.id)).toEqual(['k1']);
  });

  it('deletes only the rows of the approved target, and leaves a table the person unticked alone', async () => {
    const tables = [{ table_name: 'companies', all: true as const }, { table_name: 'contacts', all: true as const }];
    const { target } = ready(await precondition(tables));
    if (target.kind !== 'database') throw new Error('not a database target');
    const approved = { ...target, rows: target.rows!.filter((entry) => entry.tableName === 'contacts') };
    // A row added after the card was approved is not one the person saw.
    rows.contacts.push({ id: 'c3', name: 'Cy', companyId: 'k1' });

    const result = await deleteRecordsTool.execute({ tables }, { cwd, toolCallId: 'tc-1', approved });

    expect(result.failure).toBeUndefined();
    expect(rows.contacts.map((row) => row.id)).toEqual(['c3']);
    expect(rows.companies.map((row) => row.id)).toEqual(['k1']);
    expect(result.details).toEqual({
      success: true,
      message: 'Deleted 2 rows from contacts. Nothing was deleted from companies: the person unticked it, or it had no rows to delete.',
      deletedCount: 2,
      tables: [{ tableName: 'contacts', deleted: 2, failed: [] }, { tableName: 'companies', deleted: 0, kept: true, failed: [] }],
    });
    expect(result.calls).toEqual([expect.objectContaining({ tool: 'list_records', input: { table_name: 'contacts' } })]);
  });
});

describe('list_records', () => {
  const list = (params: Record<string, unknown>) => listRecordsTool.execute(listRecordsTool.parameters.parse(params), { cwd });
  const reads = () => appRequests().map((request) => request.variables);

  it('reads the rows the person signed in to the app can see, by column name, in the order of the primary key, with how many match', async () => {
    const result = await list({ table_name: 'contacts' });

    expect(result.failure).toBeUndefined();
    expect(result.details).toEqual({
      table: 'contacts',
      rows: [{ id: 'c1', name: 'Ada', company_id: 'k1' }, { id: 'c2', name: 'Bo', company_id: 'k1' }],
      total: 2,
      message: '2 rows of contacts, in the order of the primary key.',
    });
    expect(reads()).toEqual([{ first: 50, orderBy: ['ID_ASC'] }]);
  });

  it.each([
    [{ where: { company_id: 'k1', name: 'Bo' } }, { companyId: { equalTo: 'k1' }, name: { equalTo: 'Bo' } }],
    [{ rows: ['c2'] }, { id: { in: ['c2'] } }],
  ])('selects rows as records delete does: %j', async (selector, where) => {
    const result = await list({ table_name: 'contacts', ...selector });

    expect(result.details.rows).toEqual([{ id: 'c2', name: 'Bo', company_id: 'k1' }]);
    expect(reads()[0]).toMatchObject({ where });
  });

  it('keeps to --limit, and says how many rows match beyond it', async () => {
    const result = await list({ table_name: 'contacts', limit: 1 });

    expect(result.details).toMatchObject({ rows: [{ id: 'c1' }], total: 2 });
    expect((result.content[0] as { text: string }).text).toMatch(/^1 of the 2 rows of contacts/);
  });

  it('refuses a where that names no column, before it reads a row, and names the nearest column', async () => {
    const result = await list({ table_name: 'contacts', where: { nmae: 'Bo' } });

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('use "name"') });
    expect(reads()).toEqual([]);
  });

  it.each([[{ rows: ['c1'], where: { name: 'Ada' } }], [{ limit: 501 }], [{ limit: 0 }]])('refuses %j in its input', (extra) => {
    expect(listRecordsTool.parameters.safeParse({ table_name: 'contacts', ...extra }).success).toBe(false);
  });

  it('states in its input schema that rows and where exclude each other, and that where names a column', () => {
    const schema = z.toJSONSchema(listRecordsTool.parameters, { io: 'input' }) as unknown as { not?: unknown; properties: { where: { minProperties?: number } } };

    expect(schema.not).toEqual({ required: ['rows', 'where'] });
    expect(schema.properties.where.minProperties).toBe(1);
  });

  describe('a table with no single-column key', () => {
    // A many_to_many junction table: one with no key column, and one keyed by both of its columns.
    const junction = (name: string, tableName: string, all: string, keyed: boolean) => ({
      name,
      tableName,
      query: { all, create: `create${name}` },
      inflection: { tableType: name },
      fields: [field('tagId', 'tag_id', { isPrimaryKey: keyed }), field('postId', 'post_id', { isPrimaryKey: keyed })],
    });
    beforeEach(() => {
      TABLES.push(junction('PostTag', 'post_tags', 'postTags', false) as never, junction('PostLabel', 'post_labels', 'postLabels', true) as never);
      rows.post_tags = [{ tagId: 't1', postId: 'p1' }];
      rows.post_labels = [{ tagId: 't1', postId: 'p1' }];
    });

    it('reads the rows of a table with no key column in the order the server gives', async () => {
      const result = await list({ table_name: 'post_tags' });

      expect(result.failure).toBeUndefined();
      expect(result.details).toEqual({ table: 'post_tags', rows: [{ tag_id: 't1', post_id: 'p1' }], total: 1, message: '1 row of post_tags.' });
      expect(reads()).toEqual([{ first: 50 }]);
    });

    it('reads the rows of a table keyed by two columns in the order of the key', async () => {
      const result = await list({ table_name: 'post_labels' });

      expect(result.details.message).toBe('1 row of post_labels, in the order of the primary key.');
      expect(reads()).toEqual([{ first: 50, orderBy: ['TAG_ID_ASC', 'POST_ID_ASC'] }]);
    });

    it('refuses rows, before it reads a row, and says to select them with where', async () => {
      const result = await list({ table_name: 'post_tags', rows: ['t1'] });

      expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('where') });
      expect(reads()).toEqual([]);
    });
  });

  it('gives the key columns first, then the other columns in the order the server gives them', async () => {
    TABLES.push({ ...appTable('Tag', 'tags', 'tags', []), fields: [field('label', 'label'), field('id', 'id', { isPrimaryKey: true })] } as never);
    rows.tags = [{ label: 'red', id: 'g1' }];

    const result = await list({ table_name: 'tags' });

    expect(Object.keys(result.details.rows[0])).toEqual(['id', 'label']);
  });
});

describe('a table with an integer key', () => {
  const intKey = field('id', 'id', { isPrimaryKey: true, type: { gqlType: 'Int', isArray: false } });
  beforeEach(() => {
    TABLES.push({ ...appTable('Item', 'items', 'items', [field('label', 'label')]), fields: [intKey, field('label', 'label')] } as never);
    MODEL.tables.push({ id: 't-items', name: 'items', category: 'APP' });
    rows.items = [{ id: 5, label: 'five' }, { id: 6, label: 'six' }];
  });

  it('reads and deletes rows named by a key given as text, as a command line gives it', async () => {
    const listed = await listRecordsTool.execute(listRecordsTool.parameters.parse({ table_name: 'items', rows: ['5'] }), { cwd });
    const picked = await precondition([{ table_name: 'items', rows: ['6'] }]);

    expect(listed.details.rows).toEqual([{ id: 5, label: 'five' }]);
    expect(ready(picked).target).toMatchObject({ rows: [{ tableName: 'items', keys: [6] }] });
  });

  it('refuses a key that is not a number, before it reads a row', async () => {
    const result = await listRecordsTool.execute(listRecordsTool.parameters.parse({ table_name: 'items', rows: ['five'] }), { cwd });

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('"five"') });
    expect(appRequests()).toEqual([]);
  });
});

describe('a table whose name has a digit before a letter', () => {
  // The server's type name puts a capital after the digit (S3Fabcde); its root list keeps the SQL name's casing (s3fabcdes).
  // The app API has no single-row root field.
  beforeEach(() => {
    const s3 = appTable('S3Fabcde', 's3fabcde', 's3fabcdes', [field('label', 'label')]);
    TABLES.push({ ...s3, query: { ...s3.query, one: null } } as never);
    MODEL.tables.push({ id: 't-s3fabcde', name: 's3fabcde', category: 'APP' });
    rows.s3fabcde = [{ id: 'x1', label: 'one' }];
  });

  it('lists its rows and picks them to delete through the root list the server names', async () => {
    const listed = await listRecordsTool.execute(listRecordsTool.parameters.parse({ table_name: 's3fabcde' }), { cwd });
    const picked = await precondition([{ table_name: 's3fabcde', all: true }]);

    expect(listed.failure).toBeUndefined();
    expect(listed.details.rows).toEqual([{ id: 'x1', label: 'one' }]);
    expect(ready(picked).target).toMatchObject({ rows: [{ tableName: 's3fabcde', keys: ['x1'] }] });
  });
});

describe('a table with ConstructiveInternalType* string domain columns', () => {
  beforeEach(() => {
    TABLES.push(
      appTable('Member', 'members', 'members', [
        field('score', 'score', { type: { gqlType: 'Int', isArray: false } }),
        field('email', 'email', { type: { gqlType: 'ConstructiveInternalTypeEmail', isArray: false, pgType: 'email' } }),
        field('website', 'website', { type: { gqlType: 'ConstructiveInternalTypeUrl', isArray: false, pgType: 'url' } }),
      ]) as never,
    );
    MODEL.tables.push({ id: 't-members', name: 'members', category: 'APP' });
    rows.members = [{ id: 'm1', score: 42, email: 'ada@example.com', website: 'https://example.com' }];
  });

  it('includes ConstructiveInternalType* text columns ahead of numeric columns in delete_records previews', async () => {
    const { preview } = ready(await precondition([{ table_name: 'members', all: true }]));
    const query = appRequests().at(-1)?.query ?? '';
    expect(query).toMatch(/\bemail\b/);
    expect(query).toMatch(/\bwebsite\b/);
    expect(preview).toMatchObject({
      kind: 'delete-records',
      tables: [{ tableName: 'members', count: 1 }],
    });
    expect(JSON.stringify(preview)).toContain('ada@example.com');
  });
});

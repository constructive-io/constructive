import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureHost, type ToolsHost } from '../src/host';
import { ROWS_REFUSED_HINT } from '../src/failure';
import { recordAsFields } from '../src/records/rows';
import { explainAccessTool } from '../src/tools/access';
import { addRecordsTool } from '../src/tools/add-records';
import { updateRecordsTool } from '../src/tools/update-records';
import { DATABASE_ID, type FakeBackend, type GraphQLAnswer, projectAnswer, startFakeBackend, tenantMetaAnswer, testEndpointHost, writeBinding, writeEndpointsFile } from './fake-backend';
import { suggests } from './follow-up';

const DEAL = '019a1d47-0000-7000-8000-000000000001';
const ROOM = '019a1d47-0000-7000-8000-000000000002';
// The backend answers a change of this deal, or an insert of a room of this name, with a 503, so the change may have been applied.
const UNANSWERED_DEAL = '019a1d47-0000-7000-8000-000000000003';
const UNANSWERED_ROOM = 'Unanswered room';
// The backend refuses a change of this deal, or an insert of a room of this name.
const REFUSED_DEAL = '019a1d47-0000-7000-8000-000000000004';
const REFUSED_ROOM = 'Refused room';
const FORBIDDEN = { message: 'You do not have permission to do that.', extensions: { code: 'FORBIDDEN', class: 'public' } };
let metadataError: RegExp | undefined;

const field = (name: string, columnName: string, extra: Record<string, unknown> = {}) => ({
  name,
  columnName,
  isNotNull: false,
  hasDefault: false,
  type: { gqlType: name === 'id' || name.endsWith('Id') ? 'UUID' : 'String', isArray: false },
  ...extra,
});

// The app's own API: deals link to data rooms through deal.data_room_id (dataRoomId in GraphQL).
const TABLES = [
  {
    name: 'Deal',
    tableName: 'deals',
    query: { all: 'deals', one: 'deal', create: 'createDeal', update: 'updateDeal', delete: 'deleteDeal' },
    inflection: { tableType: 'Deal', createInputType: 'CreateDealInput', patchType: 'DealPatch' },
    fields: [
      field('id', 'id', { isPrimaryKey: true, hasDefault: true }),
      field('name', 'name'),
      field('stage', 'stage'),
      field('dataRoomId', 'data_room_id'),
      field('updatedAt', 'updated_at', { isWritableOnUpdate: false }),
    ],
  },
  {
    name: 'DataRoom',
    tableName: 'data_rooms',
    query: { all: 'dataRooms', one: 'dataRoom', create: 'createDataRoom', update: 'updateDataRoom', delete: 'deleteDataRoom' },
    inflection: { tableType: 'DataRoom', createInputType: 'CreateDataRoomInput', patchType: 'DataRoomPatch' },
    fields: [field('id', 'id', { isPrimaryKey: true, hasDefault: true }), field('name', 'name'), field('dealId', 'deal_id')],
  },
  {
    name: 'Parcel',
    tableName: 'parcels',
    query: { all: 'parcels', one: 'parcel', create: 'createParcel', update: 'updateParcelByCode', delete: 'deleteParcelByCode' },
    inflection: { tableType: 'Parcel', createInputType: 'CreateParcelInput', patchType: 'ParcelPatch' },
    fields: [field('code', 'code', { isPrimaryKey: true }), field('status', 'status')],
  },
];

// The input type each update mutation takes on the server.
const UPDATE_INPUT: Record<string, string> = { updateDeal: 'UpdateDealInput', updateParcelByCode: 'UpdateParcelByCodeInput' };

function appBackend(query: string, variables: Record<string, unknown>): GraphQLAnswer {
  if (metadataError?.test(query)) return {
    status: 403,
    errors: [{ message: 'Access suspended', extensions: { code: 'ACCESS_SUSPENDED' } }],
  };
  const meta = tenantMetaAnswer(query, TABLES);
  if (meta) return meta;
  const update = query.match(/\$input: (\w+)!.*?(update\w+)\(input/s);
  if (update && UPDATE_INPUT[update[2]] !== update[1]) {
    return { data: null, errors: [{ message: `Variable "$input" of type "${update[1]}!" used in position expecting type "${UPDATE_INPUT[update[2]]}!".` }] };
  }
  const input = variables.input as Record<string, Record<string, unknown> & { id?: string }>;
  if (/updateDeal\(/.test(query) && (variables.input as { id?: string }).id === UNANSWERED_DEAL) return { status: 503, errors: [{ message: 'Service Unavailable' }] };
  if (/createDataRoom\(/.test(query) && (variables.input as { dataRoom: { name?: string } }).dataRoom.name === UNANSWERED_ROOM) return { status: 503, errors: [{ message: 'Service Unavailable' }] };
  if (/updateDeal\(/.test(query) && (variables.input as { id?: string }).id === REFUSED_DEAL) return { data: null, errors: [FORBIDDEN] };
  if (/createDataRoom\(/.test(query) && (variables.input as { dataRoom: { name?: string } }).dataRoom.name === REFUSED_ROOM) return { data: null, errors: [FORBIDDEN] };
  if (/updateDeal\(/.test(query)) return { data: { updateDeal: { deal: { id: input.id, ...input.dealPatch } } } };
  if (/updateParcelByCode\(/.test(query)) return { data: { updateParcelByCode: { parcel: { code: input.code, ...input.parcelPatch } } } };
  if (/createDataRoom\(/.test(query)) return { data: { createDataRoom: { dataRoom: { id: ROOM, ...input.dataRoom } } } };
  return { data: {} };
}

// The stored rules of "data_rooms" on the control plane: none unless a test sets them, so its rules cannot be read.
type StoredRule = { policyType: string; privilege: string; permissive?: boolean; granteeName?: string; data: Record<string, unknown>; withCheck?: unknown };
let storedRules: StoredRule[] | undefined;
let storedTable = 'data_rooms';
// The grants to authenticated, each on every column or on the fields named; and whether row security is on.
let storedGrants: Array<{ privilege: string; fieldIds?: string[]; granteeName?: string }> = [];
let storedRls = true;
const EVERY_GRANT = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].map((privilege) => ({ privilege }));
const ORG_MEMBERS = { entity_field: 'entity_id', membership_type: 2 };

function controlPlane(query: string): GraphQLAnswer {
  if (!storedRules) return { data: {} };
  if (/\bpolicies\b/.test(query)) {
    return { data: { policies: { nodes: storedRules.map((rule) => ({ tableId: 't1', name: rule.policyType, permissive: true, granteeName: 'authenticated', disabled: false, withCheck: null as unknown, ...rule })) } } };
  }
  if (/\btableGrants\b/.test(query)) {
    return { data: { tableGrants: { nodes: storedGrants.map(({ privilege, fieldIds, granteeName = 'authenticated' }) => ({ tableId: 't1', privilege, granteeName, fieldIds: fieldIds ?? (null as string[] | null), isGrant: true })) } } };
  }
  if (/\bfields\b/.test(query)) return { data: { fields: { nodes: [{ id: 'f1', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null }] } } };
  if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ id: 't1', name: storedTable, category: 'APP', schemaId: 'schema-1', useRls: storedRls }] } } };
  for (const list of ['derives', 'triggers', 'entityTypeProvisions', 'foreignKeyConstraints']) {
    if (new RegExp(`\\b${list}\\b`).test(query)) return { data: { [list]: { nodes: [] } } };
  }
  return { data: {} };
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
  metadataError = undefined;
  storedRules = undefined;
  storedTable = 'data_rooms';
  storedGrants = EVERY_GRANT;
  storedRls = true;
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-records-'));
  writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb' } });
  backend = await startFakeBackend(({ host: to, query, variables }) =>
    projectAnswer(query, 'ME') ?? (to.startsWith('api-mydb.') ? appBackend(query, variables) : controlPlane(query)),
  );
  writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
  configureHost(host());
});
afterEach(async () => {
  rmSync(cwd, { recursive: true, force: true });
  await backend.close();
});

const writes = () => backend.requests.filter((request) => /^mutation/.test(request.query.trim())).map((request) => request.variables.input);
const update = (records: Record<string, unknown>[]) => updateRecordsTool.execute({ table_name: 'deals', records }, { cwd });

describe('update_records', () => {
  it('keeps a row whose answer was lost apart from a refused one, says it may have been updated, and reads that row before any retry', async () => {
    const result = await update([{ id: DEAL, stage: 'closed' }, { id: REFUSED_DEAL, stage: 'closed' }, { id: UNANSWERED_DEAL, stage: 'closed' }]);

    expect(result.details).toMatchObject({ updatedCount: 1, failedRows: [{ index: 1 }], lostRows: [{ index: 2 }] });
    expect(result.failure?.message).toMatch(/; 1 was not updated \(row 1: [^)]*\), and 1 got no answer, so it may have been updated \(row 2: [^)]*\)\.$/);
    expect(result.failure?.calls).toEqual([suggests('list_records', { table_name: 'deals', rows: [UNANSWERED_DEAL] })]);
  });

  it('says the update may have been applied, and gives the read of the rows it tried to change as its step, when the answer to the change is lost', async () => {
    const result = await update([{ id: UNANSWERED_DEAL, stage: 'closed' }]);

    expect(result.failure?.message).toMatch(/^The update of "deals" may have been applied: /);

    expect(result.failure?.calls).toEqual([suggests('list_records', { table_name: 'deals', rows: [UNANSWERED_DEAL] })]);
  });

  it('names the check a changed row must pass when an update is refused', async () => {
    storedTable = 'deals';
    storedRules = [
      { policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS },
      { policyType: 'AuthzEntityMembership', privilege: 'UPDATE', data: ORG_MEMBERS, withCheck: { $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } } },
    ];

    const result = await update([{ id: REFUSED_DEAL, stage: 'closed' }]);
    const { tables } = (await explainAccessTool.execute({ table_name: 'deals' }, { cwd })).details;
    const [read, change] = ['select', 'update'].map((privilege) => tables[0].rules.find((rule) => rule.privileges.includes(privilege as 'select'))?.words);

    expect(change).toMatch(/A changed row must pass instead: .*owner_id/);
    expect(result.failure?.hint).toBe(
      `The row to change in "deals" must pass this rule: ${change} The row is read back after the update, so it must pass this read rule too: ${read} ` +
        'The row, or the person signed in to the app, does not pass one of the rules: check the values the rules read in the row, such as the id it gives for an owner, an organization or a team. A credential that may only read is refused the same way.',
    );
  });

  it('sets columns by their column names, on the row its primary key names', async () => {
    const result = await update([{ id: DEAL, data_room_id: ROOM, stage: 'diligence' }]);

    expect(result.failure).toBeUndefined();
    expect(writes()).toEqual([{ id: DEAL, dealPatch: { dataRoomId: ROOM, stage: 'diligence' } }]);
    expect(result.details).toMatchObject({ success: true, updatedCount: 1, rows: [{ id: DEAL, dataRoomId: ROOM, stage: 'diligence' }] });
    expect(result.calls).toEqual([expect.objectContaining({ tool: 'list_records', input: { table_name: 'deals', rows: [DEAL] } })]);
  });

  it.each<[Record<string, unknown>, string]>([
    [{ data_room_id: ROOM }, 'Row 0 names no row: give its "id".'],
    [{ id: DEAL }, 'Row 0 sets no column besides "id".'],
    [{ id: DEAL, updated_at: '2026-11-29T00:00:00Z' }, 'Row 0 sets "updated_at", which the app API does not let anyone change.'],
  ])('refuses %j before it changes any row', async (record, message) => {
    const result = await update([record]);

    expect(result.failure).toMatchObject({ code: 'invalid-input', message });
    expect(writes()).toEqual([]);
  });

  it('names a row, and points a column, at sample rows the host seeded, in any case', async () => {
    configureHost(host({ seededRows: async () => ({ deals: [DEAL], DataRooms: [ROOM] }) }));

    const result = await update([{ id: '@Deals[0]', data_room_id: '@data_rooms[0]' }]);

    expect(result.failure).toBeUndefined();
    expect(writes()).toEqual([{ id: DEAL, dealPatch: { dataRoomId: ROOM } }]);
  });

  it.each<[string, unknown]>([
    ['an id', DEAL],
    ['a sample row', '@deals[0]'],
  ])('takes the field name over the column name when both give a value, when the column name gives %s', async (_, other) => {
    configureHost(host({ seededRows: async () => ({ deals: [DEAL] }) }));

    const result = await update([{ id: DEAL, dataRoomId: ROOM, data_room_id: other }]);

    expect(result.failure).toBeUndefined();
    expect(writes()).toEqual([{ id: DEAL, dealPatch: { dataRoomId: ROOM } }]);
  });

  it('refuses a sample row that was not seeded, on a host that seeds rows and on one that does not', async () => {
    for (const extra of [{ seededRows: async () => ({ deals: [DEAL] }) }, {}]) {
      configureHost(host(extra));
      const result = await update([{ id: '@deals[3]', stage: 'won' }]);
      expect(result.failure).toMatchObject({ code: 'invalid-input', message: 'Row 0 names "@deals[3]", but no sample row was seeded there: use the row\'s id.' });
    }
    expect(writes()).toEqual([]);
  });

  it('updates a table whose primary key is not id, with the input type its update mutation takes', async () => {
    const result = await updateRecordsTool.execute({ table_name: 'parcels', records: [{ code: 'P-7', status: 'sold' }] }, { cwd });

    expect(result.failure).toBeUndefined();
    expect(writes()).toEqual([{ code: 'P-7', parcelPatch: { status: 'sold' } }]);
  });

  it.each([null, ''])('clears a column given as %j', async (value) => {
    await update([{ id: DEAL, data_room_id: value }]);

    expect(writes()).toEqual([{ id: DEAL, dealPatch: { dataRoomId: null } }]);
  });
});

describe('add_records', () => {
  const add = (records: Record<string, unknown>[]) => addRecordsTool.execute({ table_name: 'data_rooms', records }, { cwd });

  it.each([/query ConstructiveMetaContract\b/, /query ConstructiveMeta\b/])(
    'reports a suspended database from metadata request %s without writing',
    async (request) => {
      metadataError = request;
      const result = await add([{ name: 'New room' }]);
      expect(result.details).toMatchObject({ code: 'database-unavailable' });
      expect(backend.requests.some(({ query }) => /createDataRoom\(/.test(query))).toBe(false);
    },
  );
  it('keeps a row whose answer was lost apart from a refused one, says it may have been inserted, and reads the table before any retry', async () => {
    const result = await add([{ name: 'Arcadia room' }, { name: REFUSED_ROOM }, { name: UNANSWERED_ROOM }]);

    expect(result.details).toMatchObject({ createdCount: 1, failedRows: [{ index: 1 }], lostRows: [{ index: 2 }] });
    expect(result.failure?.message).toMatch(/; 1 was not inserted \(row 1: [^)]*\), and 1 got no answer, so it may have been inserted \(row 2: [^)]*\)\.$/);
    expect(result.failure?.hint).toMatch(/^Read back the rows in details\.lostRows before you try them again/);
    expect(result.failure?.calls).toEqual([suggests('list_records', { table_name: 'data_rooms' })]);
  });

  it('names the rules a refused insert had to pass, in the words the read of the table\'s rules gives', async () => {
    storedRules = [
      { policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS },
      { policyType: 'AuthzEntityMembership', privilege: 'INSERT', data: ORG_MEMBERS },
      { policyType: 'AuthzNotReadOnly', privilege: 'INSERT', permissive: false, granteeName: 'public', data: ORG_MEMBERS },
      { policyType: 'AuthzDirectOwner', privilege: 'DELETE', data: { entity_field: 'owner_id' } },
      { policyType: 'AuthzDenyAll', privilege: 'INSERT', permissive: false, granteeName: 'anonymous', data: {} },
    ];

    const result = await add([{ name: REFUSED_ROOM }]);
    const { tables } = (await explainAccessTool.execute({ table_name: 'data_rooms' }, { cwd })).details;
    const wordsOf = (type: string) => tables[0].rules.find((rule) => rule.$type === type)?.words;
    const [members, notReadOnly, owner, denied] = ['AuthzEntityMembership', 'AuthzNotReadOnly', 'AuthzDirectOwner', 'AuthzDenyAll'].map(wordsOf);

    expect(result.failure).toMatchObject({ code: 'permission-denied', calls: [suggests('explain_access', { table_name: 'data_rooms' })] });
    expect(result.failure?.hint).toBe(
      `A new row of "data_rooms" must pass this rule: ${members} It must also pass this limit: ${notReadOnly} ` +
        `The row is read back after the insert, so it must pass this read rule too: ${members} ` +
        'The row, or the person signed in to the app, does not pass one of the rules: check the values the rules read in the row, such as the id it gives for an owner, an organization or a team. A credential that may only read is refused the same way.',
    );
    expect(members).toMatch(/entity_id/);
    expect(result.failure?.hint).not.toContain(owner);
    // The limit for people who are not signed in does not decide for the person signed in to the app.
    expect(denied).toBeDefined();
    expect(result.failure?.hint).not.toContain(denied);
  });

  it('says a table with no rule for insert lets no one insert', async () => {
    storedRules = [{ policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS }];

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toBe('"data_rooms" has no rule for insert, so its rules let no one insert: add one, or read the rules of the table.');
  });

  it('names a missing grant, not the rules, when the table does not grant the insert', async () => {
    storedRules = [
      { policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS },
      { policyType: 'AuthzEntityMembership', privilege: 'INSERT', data: ORG_MEMBERS },
    ];
    storedGrants = [{ privilege: 'SELECT' }];

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure).toMatchObject({ code: 'permission-denied', calls: [suggests('explain_access', { table_name: 'data_rooms' })] });
    expect(result.failure?.hint).toBe(
      '"data_rooms" does not grant insert to authenticated, so no one signed in to the app may insert its rows, whatever its rules say. Grant it, or read the rules and grants of the table.',
    );
  });

  it('names a missing grant of select, which the read of the new row needs', async () => {
    storedRules = [{ policyType: 'AuthzEntityMembership', privilege: 'INSERT', data: ORG_MEMBERS }];
    storedGrants = [{ privilege: 'INSERT' }];

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toBe(
      '"data_rooms" does not grant select to authenticated, so no one signed in to the app may select its rows, whatever its rules say. The row is read back after the insert, so the insert needs it. Grant it, or read the rules and grants of the table.',
    );
  });

  it('says a grant of insert on some columns refuses a row that gives another, beside the rules', async () => {
    storedRules = [
      { policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS },
      { policyType: 'AuthzEntityMembership', privilege: 'INSERT', data: ORG_MEMBERS },
    ];
    storedGrants = [{ privilege: 'SELECT' }, { privilege: 'INSERT', fieldIds: ['f1'] }];

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toMatch(/^A new row of "data_rooms" must pass this rule: /);
    expect(result.failure?.hint).toContain('The grant of insert covers only the columns entity_id, so a row that gives another column is refused too. The row, or the person');
  });

  it('keeps the rules, and says who holds the grant, when insert is granted only to another role', async () => {
    storedRules = [
      { policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS },
      { policyType: 'AuthzEntityMembership', privilege: 'INSERT', granteeName: 'editor', data: ORG_MEMBERS },
    ];
    storedGrants = [{ privilege: 'SELECT' }, { privilege: 'INSERT', granteeName: 'editor' }];

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toMatch(/^A new row of "data_rooms" must pass this rule: \(only for the role editor\) /);
    expect(result.failure?.hint).toContain('The table grants insert only to editor, not to authenticated, so a person who does not act under that role is refused whatever the rules say. If the person does act under that role, the row, or the person, does not pass one of the rules: ');
  });

  it('says who holds the grant when the table has no rule for insert either', async () => {
    storedRules = [{ policyType: 'AuthzEntityMembership', privilege: 'SELECT', data: ORG_MEMBERS }];
    storedGrants = [{ privilege: 'SELECT' }, { privilege: 'INSERT', granteeName: 'editor' }];

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toBe(
      '"data_rooms" has no rule for insert, so its rules let no one insert: add one, or read the rules of the table. The table grants insert only to editor, not to authenticated, so a person who does not act under that role is refused whatever the rules say.',
    );
  });

  it('keeps the hint it had when row security is off and the grants cover the insert', async () => {
    storedRules = [{ policyType: 'AuthzEntityMembership', privilege: 'INSERT', data: ORG_MEMBERS }];
    storedRls = false;

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toBe(ROWS_REFUSED_HINT);
  });

  it('names a missing grant when row security is off', async () => {
    storedRules = [];
    storedGrants = [{ privilege: 'SELECT' }];
    storedRls = false;

    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure?.hint).toMatch(/^"data_rooms" does not grant insert to authenticated/);
  });

  it('keeps the hint to read the rules when a refused insert cannot read them', async () => {
    const result = await add([{ name: REFUSED_ROOM }]);

    expect(result.failure).toMatchObject({ code: 'permission-denied', hint: ROWS_REFUSED_HINT, calls: [suggests('explain_access', { table_name: 'data_rooms' })] });
  });

  it('says the insert may have been applied, not that it failed, when the answer to it is lost', async () => {
    const result = await add([{ name: UNANSWERED_ROOM }]);

    expect(result.failure?.message).toMatch(/^The insert into "data_rooms" may have been applied: /);
  });

  it('points a new row at a seeded row by its column name, and gives the new rows\' keys so a later call can name them', async () => {
    configureHost(host({ seededRows: async () => ({ deals: [DEAL] }) }));

    const result = await add([{ name: 'Arcadia room', deal_id: '@deals[0]' }]);

    expect(writes()).toEqual([{ dataRoom: { name: 'Arcadia room', dealId: DEAL } }]);
    expect(result.content[0]).toEqual({ type: 'text', text: `Inserted 1 row into data_rooms.\nThe new row's id value: "${ROOM}".` });
    expect(result.calls).toEqual([expect.objectContaining({ tool: 'list_records', input: { table_name: 'data_rooms', rows: [ROOM] } })]);
  });

  it('keeps a value given under one name when the other name for the same column is empty', async () => {
    await add([{ name: 'Arcadia', dealId: DEAL, deal_id: null }]);

    expect(writes()).toEqual([{ dataRoom: { name: 'Arcadia', dealId: DEAL } }]);
  });

  it('refuses a name that is no column of the table before it inserts any row, and names the nearest column', async () => {
    const result = await add([{ name: 'Arcadia' }, { name: 'Beacon', deals_id: DEAL }]);

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: 'Row 1 names "deals_id", which is not a column of data_rooms: use "deal_id".' });
    expect(writes()).toEqual([]);
  });
});

describe('recordAsFields', () => {
  it('maps a column whose field name is also an inherited object property', () => {
    const table = { name: 'Note', fields: [field('id', 'id', { isPrimaryKey: true }), field('toString', 'to_string')] };

    const result = recordAsFields(table as never, 'notes', 0, { to_string: 'kept' }, new Map(), true);

    expect(result).toEqual({ kind: 'ok', value: { toString: 'kept' } });
  });
});

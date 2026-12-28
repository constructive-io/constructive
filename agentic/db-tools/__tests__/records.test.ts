import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureHost, type ToolsHost } from '../src/host';
import { recordAsFields } from '../src/records/rows';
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
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-records-'));
  writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb' } });
  backend = await startFakeBackend(({ host: to, query, variables }) =>
    projectAnswer(query, 'ME') ?? (to.startsWith('api-mydb.') ? appBackend(query, variables) : { data: {} }),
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

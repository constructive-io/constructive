import type { ImportRunTransport, ImportTable, NormalizedImportPlan, PlannedRow } from '../src';
import {
  executeImportRun, executeWorkbookPlan, planNormalizedImport, planWorkbookImport, readCsv, rollbackImportRun
} from '../src';

type Row = Record<string, unknown>;

/** An in-memory database: one map of rows per table, with a shared write log. */
function database(seed: Record<string, Row[]> = {}) {
  const data = new Map<string, Map<string, Row>>();
  const log: string[] = [];
  let sequence = 0;
  const rowsOf = (table: string) => {
    let rows = data.get(table);
    if (!rows) data.set(table, rows = new Map());
    return rows;
  };
  const insert = (table: string, values: Row) => {
    const id = `${table}-${++sequence}`;
    rowsOf(table).set(id, { ...values });
    log.push(`create ${id}`);
    return id;
  };
  for (const [table, rows] of Object.entries(seed)) rows.forEach((row) => insert(table, row));
  log.length = 0;
  const transport = (table: string): ImportRunTransport => ({
    createOne: async (values) => insert(table, values),
    findByMatchKey: async (key) => [...rowsOf(table)].find(([, row]) =>
      Object.entries(key).every(([column, value]) => String(row[column]) === String(value)))?.[0] ?? null,
    readRow: async (id) => rowsOf(table).has(id) ? { ...rowsOf(table).get(id)! } : null,
    updateOne: async (id, values) => {
      Object.assign(rowsOf(table).get(id)!, values);
      log.push(`update ${id}`);
    },
    deleteOne: async (id) => {
      rowsOf(table).delete(id);
      log.push(`delete ${id}`);
    }
  });
  const all = (table: string) => [...rowsOf(table).values()];
  return { transport, all, log };
}

const text = (name: string, required = false) => ({ name, label: name, kind: 'text' as const, required });
const table = (name: string, ...fields: ImportTable['fields']): ImportTable =>
  ({ name, label: name, ownerFields: [], fields });

const customers = table('customers', text('code', true), text('name'));
const orders = table('orders', text('number', true), text('customerId'));

const plan = (customerCsv: string, orderCsv: string, parent = customers): NormalizedImportPlan => {
  const sheets = [{ name: 'orders', csv: readCsv(orderCsv) }, { name: 'customers', csv: readCsv(customerCsv) }];
  const mapping = (name: string, target: ImportTable, index: number) => ({
    sheetName: name, targetTable: name, table: target,
    choice: { table: name, mapping: target.fields.slice(0, sheets[index].csv.header.length).map((field) => field.name), dateOrder: 'mdy' as const }
  });
  return planNormalizedImport({
    sheets, mappings: [mapping('orders', orders, 0), mapping('customers', parent, 1)],
    foreignKeys: [{ fromTable: 'orders', fromColumn: 'customerId', toTable: 'customers', toColumn: 'code' }]
  });
};

test('imports parents first, writes their ids into children and rolls back children first', async () => {
  const db = database();
  const result = await executeWorkbookPlan(plan('code,name\nC1,Ada\nC2,Bo', 'number,customer\n1,C2\n2,C1'), db.transport);
  expect(result).toMatchObject({
    outcome: 'done', stopReason: null,
    tables: [{ table: 'customers', added: 2, failures: [] }, { table: 'orders', added: 2, failures: [] }]
  });
  expect(db.all('orders')).toEqual([{ number: '1', customerId: 'customers-2' }, { number: '2', customerId: 'customers-1' }]);
  expect(result.manifest.tables).toEqual([
    { table: 'customers', created: ['customers-1', 'customers-2'], updated: [], unconfirmed: 0 },
    { table: 'orders', created: ['orders-3', 'orders-4'], updated: [], unconfirmed: 0 }
  ]);

  db.log.length = 0;
  const saved = JSON.parse(JSON.stringify(result.manifest));
  const rollback = await rollbackImportRun(saved, db.transport);
  expect(rollback).toMatchObject({ complete: true, deleted: 4, restored: 0, failures: [], remaining: { tables: [] } });
  expect(db.log).toEqual(['delete orders-4', 'delete orders-3', 'delete customers-2', 'delete customers-1']);
  expect(saved).toEqual(result.manifest);
});

test('links existing parents, and fails children of missing parents unless creation is configured', async () => {
  const workbook = plan('code,name\nC1,Ada', 'number,customer\n1,C1\n2,OLD\n3,NEW\n4,NEW\n5,');
  const db = database({ customers: [{ code: 'OLD' }] });
  const strict = await executeWorkbookPlan(workbook, db.transport);
  expect(strict.tables[1]).toMatchObject({
    total: 5, added: 3, notSent: 0,
    failures: [
      { row: 4, sourceSheet: 'orders', cells: ['3', 'NEW'], reason: 'No matching customers “NEW”.' },
      { row: 5, reason: 'No matching customers “NEW”.' }
    ]
  });

  const fresh = database({ customers: [{ code: 'OLD' }] });
  const created = await executeWorkbookPlan(workbook, fresh.transport, { createMissingParents: ['customers'] });
  expect(created.tables[0]).toMatchObject({ added: 1, parentsCreated: 1 });
  expect(created.tables[1]).toMatchObject({ added: 5, failures: [] });
  expect(fresh.all('customers')).toEqual([{ code: 'OLD' }, { code: 'C1', name: 'Ada' }, { code: 'NEW' }]);
  expect(fresh.all('orders').map((row) => row.customerId))
    .toEqual(['customers-2', 'customers-1', 'customers-3', 'customers-3', undefined]);
  await rollbackImportRun(created.manifest, fresh.transport);
  expect(fresh.all('customers')).toEqual([{ code: 'OLD' }]);
  expect(fresh.all('orders')).toEqual([]);
});

test('creates parents of a table that is only in the database, and needs its required fields', async () => {
  const workbook = planNormalizedImport({
    sheets: [{ name: 'orders', csv: readCsv('number,customer\n1,C9') }],
    mappings: [{
      sheetName: 'orders', targetTable: 'orders', table: orders,
      choice: { table: 'orders', mapping: ['number', 'customerId'], dateOrder: 'mdy' }
    }],
    foreignKeys: [{ fromTable: 'orders', fromColumn: 'customerId', toTable: 'customers', toColumn: 'code' }]
  });
  const db = database();
  const result = await executeWorkbookPlan(workbook, db.transport, { createMissingParents: true, parentTables: [customers] });
  expect(result.tables.map(({ table }) => table)).toEqual(['customers', 'orders']);
  expect(result.manifest.tables.map(({ table }) => table)).toEqual(['customers', 'orders']);

  const strictParent = table('customers', text('code', true), text('name', true));
  const refused = await executeWorkbookPlan(workbook, database().transport,
    { createMissingParents: true, parentTables: [strictParent] });
  expect(refused.tables[0].failures).toEqual([expect.objectContaining({
    reason: 'Cannot create customers “C9”: name is required.'
  })]);
});

test('does not create a parent from its key when its own row failed', async () => {
  const workbook = plan('code,name\nC1,', 'number,customer\n1,C1', table('customers', text('code', true), text('name', true)));
  const db = database();
  const result = await executeWorkbookPlan(workbook, db.transport, { createMissingParents: true });
  expect(result.tables[1].failures).toEqual([expect.objectContaining({ reason: 'The parent customers “C1” was not imported.' })]);
  expect(db.log).toEqual([]);
});

test('fills a required column from the parent id when the edge names it', async () => {
  const linked = table('orders', text('number', true), text('customerCode'), text('customerId', true));
  const workbook = planNormalizedImport({
    sheets: [
      { name: 'orders', csv: readCsv('number,customer\n1,C1\n2,') },
      { name: 'customers', csv: readCsv('code\nC1') }
    ],
    mappings: [{
      sheetName: 'orders', targetTable: 'orders', table: linked,
      choice: { table: 'orders', mapping: ['number', 'customerCode'], dateOrder: 'mdy' }
    }, {
      sheetName: 'customers', targetTable: 'customers', table: customers,
      choice: { table: 'customers', mapping: ['code'], dateOrder: 'mdy' }
    }],
    foreignKeys: [{ fromTable: 'orders', fromColumn: 'customerCode', toTable: 'customers', toColumn: 'code', idColumn: 'customerId' }]
  });
  expect(workbook.issues).toEqual([expect.objectContaining({ kind: 'row', row: 3, reason: 'customerId is required.' })]);
  expect(workbook.summary).toMatchObject({ readyRows: 2, invalidRows: 1 });
  expect(workbook.ready).toBe(false);
  const db = database();
  const result = await executeWorkbookPlan(workbook, db.transport);
  expect(db.all('orders')).toEqual([{ number: '1', customerId: 'customers-1' }]);
  expect(result.tables[1].failures).toEqual([expect.objectContaining({ row: 3, reason: 'customerId is required.' })]);
});

test('runs an inferred workbook plan through three levels', async () => {
  const sheet = (name: string, csv: string) => ({ name, csv: readCsv(csv) });
  const workbook = planWorkbookImport([
    sheet('Line Items', 'order_id,qty\n100,1\n101,2'),
    sheet('Orders', 'id,customer_id\n100,7\n101,7'),
    sheet('Customers', 'id,name\n7,Ada')
  ]);
  const db = database();
  const result = await executeWorkbookPlan(workbook, db.transport);
  expect(result.tables.map(({ table }) => table)).toEqual(['customers', 'orders', 'line_items']);
  expect(db.all('orders').map((row) => row.customer_id)).toEqual(['7', '7']);
  expect(db.all('line_items').map((row) => row.order_id)).toEqual(['100', '101']);
});

test('refuses a plan that cannot run', async () => {
  const workbook = planNormalizedImport({ sheets: [], mappings: [], foreignKeys: [] });
  await expect(executeWorkbookPlan({ ...workbook, issues: [{ kind: 'cycle', reason: 'loop' }] }, database().transport))
    .rejects.toThrow('loop');
});

test('a fatal write stops later tables and keeps what was written in the manifest', async () => {
  const db = database();
  const result = await executeWorkbookPlan(plan('code\nC1\nC2', 'number,customer\n1,C1'), (name) => {
    const transport = db.transport(name);
    let writes = 0;
    return {
      ...transport,
      createOne: async (values) => {
        if (writes++) throw Object.assign(new Error('permission denied'), { status: 403 });
        return transport.createOne(values);
      }
    };
  }, { concurrency: 1 });
  expect(result).toMatchObject({ outcome: 'stopped', stopReason: 'permission denied' });
  expect(result.tables[1]).toMatchObject({ total: 1, added: 0, notSent: 1 });
  expect(result.manifest.tables).toEqual([{ table: 'customers', created: ['customers-1'], updated: [], unconfirmed: 0 }]);
});

const contacts = table('contacts', text('email', true), text('name'), text('note'));
const row = (n: number, values: Row): PlannedRow => ({ row: n, cells: [], values, problems: [] });
const upsert = { duplicateMode: 'upsert' as const, matchKey: { columns: ['email'] } };

test('snapshots rows before updating them and restores the first values', async () => {
  const db = database({ contacts: [{ email: 'a@x.io', name: 'Old', note: null }] });
  const bulkUpsert = jest.fn();
  const { result, manifest } = await executeImportRun(
    { ...db.transport('contacts'), bulkUpsert },
    { ...contacts, uniqueConstraints: [{ name: 'contacts_email_key', columns: ['email'] }] },
    [
      row(2, { email: 'a@x.io', name: 'First' }),
      row(3, { email: 'a@x.io', name: 'Second', note: 'hi' }),
      row(4, { email: 'b@x.io', name: 'New' }),
      row(5, { email: 'b@x.io', name: 'Newer' })
    ],
    { ...upsert, runId: 'run-1' }
  );
  expect(result).toMatchObject({ added: 1, updated: 3 });
  expect(bulkUpsert).not.toHaveBeenCalled();
  expect(manifest).toMatchObject({ runId: 'run-1', tables: [{ created: ['contacts-2'] }] });
  expect(manifest.tables[0].updated[0]).toEqual({
    id: 'contacts-1', before: { email: 'a@x.io', name: 'Old', note: null }, columns: ['name']
  });

  const rollback = await rollbackImportRun(manifest, db.transport);
  expect(rollback).toMatchObject({ complete: true, deleted: 1, restored: 2 });
  expect(db.all('contacts')).toEqual([{ email: 'a@x.io', name: 'Old', note: null }]);
});

test('does not update a row that it cannot snapshot', async () => {
  const db = database({ contacts: [{ email: 'a@x.io' }] });
  const { result } = await executeImportRun(db.transport('contacts'), contacts,
    [row(2, { email: 'a@x.io', name: 'New' })], upsert);
  expect(result.failures).toEqual([expect.objectContaining({ reason: expect.stringContaining('was not updated') })]);
  expect(db.log).toEqual([]);
});

test('records bulk ids, and stops when a transport does not report them', async () => {
  const bulk = (value: unknown): ImportRunTransport => ({
    ...database().transport('contacts'), bulkCreate: async () => value as { ids: string[] }
  });
  const rows = [row(2, { email: 'a@x.io' }), row(3, { email: 'b@x.io' })];
  const tracked = await executeImportRun(bulk({ ids: ['1', '2'] }), contacts, rows);
  expect(tracked.manifest.tables[0]).toMatchObject({ created: ['1', '2'], unconfirmed: 0 });
  const untracked = await executeImportRun(bulk({ affectedCount: 2 }), contacts, rows);
  expect(untracked.result).toMatchObject({ added: 2, stopReason: expect.stringContaining('rolled back') });
  expect(untracked.manifest.tables[0]).toMatchObject({ created: [], unconfirmed: 2 });
  const rollback = await rollbackImportRun(untracked.manifest, database().transport);
  expect(rollback).toMatchObject({ complete: false, deleted: 0, remaining: { tables: [{ unconfirmed: 2 }] } });
});

test('counts an unconfirmed create', async () => {
  const transport: ImportRunTransport = {
    ...database().transport('contacts'),
    createOne: async () => { throw Object.assign(new Error('Bad gateway'), { status: 502 }); }
  };
  const { manifest } = await executeImportRun(transport, contacts, [row(2, { email: 'a@x.io' })]);
  expect(manifest.tables[0]).toMatchObject({ created: [], unconfirmed: 1 });
});

test('a failed child delete leaves parents in place, and the remainder can be retried', async () => {
  const db = database();
  const { manifest } = await executeWorkbookPlan(plan('code\nC1', 'number,customer\n1,C1\n2,C1'), db.transport);
  const first = await rollbackImportRun(manifest, (name) => ({
    ...db.transport(name),
    deleteOne: async (id) => {
      if (id === 'orders-2') throw new Error('still referenced');
      return db.transport(name).deleteOne(id);
    }
  }));
  expect(first).toMatchObject({
    complete: false, deleted: 1,
    failures: [{ table: 'orders', id: 'orders-2', action: 'delete', reason: 'still referenced' }]
  });
  expect(db.all('customers')).toHaveLength(1);
  const second = await rollbackImportRun(first.remaining, db.transport);
  expect(second).toMatchObject({ complete: true, deleted: 2 });
});

test('retries a restore after deleting the created row that held its unique value', async () => {
  const db = database({ contacts: [{ email: 'a@x.io', name: 'Old' }] });
  const { manifest } = await executeImportRun(db.transport('contacts'), contacts,
    [row(2, { email: 'a@x.io', name: 'New' }), row(3, { email: 'b@x.io', name: 'Old' })], upsert);
  const result = await rollbackImportRun(manifest, (name) => ({
    ...db.transport(name),
    updateOne: async (id, values) => {
      if (db.all(name).length > 1) throw new Error('duplicate key');
      return db.transport(name).updateOne!(id, values);
    }
  }));
  expect(result).toMatchObject({ complete: true, deleted: 1, restored: 1, failures: [] });
});

test('an unconfirmed child insert keeps its parents until it has been checked', async () => {
  const db = database();
  const { manifest } = await executeWorkbookPlan(plan('code\nC1', 'number,customer\n1,C1'), (name) => ({
    ...db.transport(name),
    ...(name === 'orders' ? { createOne: async () => { throw Object.assign(new Error('Bad gateway'), { status: 502 }); } } : {})
  }));
  const first = await rollbackImportRun(manifest, db.transport);
  expect(first).toMatchObject({ complete: false, deleted: 0 });
  expect(first.remaining.tables.map((entry) => entry.table)).toEqual(['customers', 'orders']);
  expect(db.all('customers')).toHaveLength(1);

  first.remaining.tables[1].unconfirmed = 0;
  expect(await rollbackImportRun(first.remaining, db.transport)).toMatchObject({ complete: true, deleted: 1 });
});

test('keeps a numeric reference that cannot hold the parent id', async () => {
  const sheet = (name: string, csv: string) => ({ name, csv: readCsv(csv) });
  const workbook = planWorkbookImport([sheet('Orders', 'id,customer_id\n100,7\n101,7'), sheet('Customers', 'id,name\n7,Ada')]);
  const db = database();
  const result = await executeWorkbookPlan(workbook, db.transport);
  expect(result.tables[1]).toMatchObject({ added: 2, failures: [] });
  expect(db.all('orders').map((row) => row.customer_id)).toEqual(['7', '7']);

  const numbered = database();
  await executeWorkbookPlan(workbook, (name) => ({ ...numbered.transport(name), createOne: async (values) => {
    await numbered.transport(name).createOne(values);
    return '42';
  } }));
  expect(numbered.all('orders').map((row) => row.customer_id)).toEqual(['42', '42']);
});

test('does not stub a parent whose extracted row was rejected', async () => {
  const parent = table('customers', text('code', true), { ...text('age'), kind: 'integer' });
  const workbook = planNormalizedImport({
    sheets: [{ name: 'orders', csv: readCsv('number,customer,age\n1,C1,old') }],
    mappings: [{
      sheetName: 'orders', targetTable: 'orders', table: orders,
      choice: { table: 'orders', mapping: ['number', 'customerId', null], dateOrder: 'mdy' }
    }],
    tables: [parent],
    extractions: [{
      sourceSheet: 'orders', targetTable: 'customers', naturalKeyColumns: ['code'], columns: { code: 'customer', age: 'age' }
    }],
    foreignKeys: [{ fromTable: 'orders', fromColumn: 'customerId', toTable: 'customers', toColumn: 'code' }]
  });
  const db = database();
  const result = await executeWorkbookPlan(workbook, db.transport, { createMissingParents: true });
  expect(result.tables[1].failures).toEqual([expect.objectContaining({ reason: 'The parent customers “C1” was not imported.' })]);
  expect(db.log).toEqual([]);

  const existing = database({ customers: [{ code: 'C1' }] });
  await executeWorkbookPlan(workbook, existing.transport, { createMissingParents: true });
  expect(existing.all('orders')).toEqual([{ number: '1', customerId: 'customers-1' }]);
});

test('counts the rows of a bulk skip from the returned ids', async () => {
  const db = database();
  const transport: ImportRunTransport = {
    ...db.transport('contacts'),
    findByMatchKey: undefined,
    bulkCreate: async ({ values }) => ({ ids: [await db.transport('contacts').createOne(values[0])] })
  };
  const { result, manifest } = await executeImportRun(
    transport,
    { ...contacts, uniqueConstraints: [{ name: 'contacts_email_key', columns: ['email'] }] },
    [row(2, { email: 'a@x.io' }), row(3, { email: 'b@x.io' })],
    { duplicateMode: 'skip', matchKey: { columns: ['email'] } }
  );
  expect(result).toMatchObject({ added: 1, skipped: 1, failures: [], stopReason: null });
  expect(await rollbackImportRun(manifest, db.transport)).toMatchObject({ complete: true, deleted: 1 });
});

test('does not count a row with a partial composite reference to an idColumn as ready', () => {
  const linked = table('orders', text('region'), text('code'), text('customerId'));
  const workbook = planNormalizedImport({
    sheets: [{ name: 'orders', csv: readCsv('region,code\neu,') }],
    mappings: [{
      sheetName: 'orders', targetTable: 'orders', table: linked,
      choice: { table: 'orders', mapping: ['region', 'code'], dateOrder: 'mdy' }
    }],
    tables: [table('customers', text('region'), text('code'))],
    foreignKeys: [{
      fromTable: 'orders', toTable: 'customers', fromColumn: 'region', toColumn: 'region', idColumn: 'customerId',
      compositeColumns: [{ fromColumn: 'region', toColumn: 'region' }, { fromColumn: 'code', toColumn: 'code' }]
    }]
  });
  expect(workbook.issues).toEqual([expect.objectContaining({ row: 2, reason: 'A value of this reference is missing.' })]);
  expect(workbook.summary).toMatchObject({ readyRows: 0, invalidRows: 1 });
});

test('keeps the columns of one reference when another reference shares them', async () => {
  const linked = table('orders', text('number'), text('customerId'), text('sku'), text('productId'));
  const workbook = (idColumn: string | null) => planNormalizedImport({
    sheets: [{ name: 'orders', csv: readCsv('number,customer,sku\n1,C1,S1') }],
    mappings: [{
      sheetName: 'orders', targetTable: 'orders', table: linked,
      choice: { table: 'orders', mapping: ['number', 'customerId', 'sku'], dateOrder: 'mdy' }
    }],
    tables: [customers, table('products', text('customer'), text('sku'))],
    existingRows: new Map([['customers', [{ code: 'C1' }]], ['products', [{ customer: 'C1', sku: 'S1' }]]]),
    foreignKeys: [
      { fromTable: 'orders', fromColumn: 'customerId', toTable: 'customers', toColumn: 'code', idColumn },
      {
        fromTable: 'orders', toTable: 'products', fromColumn: 'customerId', toColumn: 'customer', idColumn: 'productId',
        compositeColumns: [{ fromColumn: 'customerId', toColumn: 'customer' }, { fromColumn: 'sku', toColumn: 'sku' }]
      }
    ]
  });
  const seed = { customers: [{ code: 'C1' }], products: [{ customer: 'C1', sku: 'S1' }] };
  const replaced = database(seed);
  await executeWorkbookPlan(workbook('customerId'), replaced.transport);
  expect(replaced.all('orders')).toEqual([{ number: '1', customerId: 'customers-1', productId: 'products-2' }]);

  const kept = database(seed);
  await executeWorkbookPlan(workbook(null), kept.transport);
  expect(kept.all('orders')).toEqual([{ number: '1', customerId: 'C1', productId: 'products-2' }]);
});

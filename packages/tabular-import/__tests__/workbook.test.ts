import {
  detectWorkbookForeignKeys, planNormalizedImport, planWorkbookImport, readCsv, type TableSchemaArtifact
} from '../src';

const sheet = (name: string, text: string) => ({ name, csv: readCsv(text) });

test('orders three related sheets without joining unrelated overlapping IDs', () => {
  const inputs = [
    sheet('Line Items', 'id,orderId\n100,10\n101,11\n102,10'),
    sheet('Orders', 'id,customerId\n10,1\n11,2\n12,1'),
    sheet('Customers', 'id,name\n1,Arthur\n2,May'),
    sheet('Products', 'id,name\n1,Widget\n2,Sprocket')
  ];
  const plan = planWorkbookImport(inputs);
  expect(plan.foreignKeys).toEqual(detectWorkbookForeignKeys(inputs));
  expect(plan.foreignKeys).toEqual([
    expect.objectContaining({ fromTable: 'line_items', fromColumn: 'order_id', toTable: 'orders', toColumn: 'external_id', matchRatio: 1 }),
    expect.objectContaining({ fromTable: 'orders', fromColumn: 'customer_id', toTable: 'customers', toColumn: 'external_id', matchRatio: 1 })
  ]);
  expect(plan.stages.map(({ targetTable }) => targetTable)).toEqual(['customers', 'products', 'orders', 'line_items']);
  expect(plan).toMatchObject({ previewOnly: false, ready: true, summary: { readyRows: 10, sheetCount: 4 } });
});

test('reports a cycle between named foreign keys rather than emitting invalid stages', () => {
  const plan = planWorkbookImport([
    sheet('Teams', 'id,lead_id\n10,22\n11,23'),
    sheet('Leads', 'id,team_id\n22,10\n23,11')
  ]);
  expect(plan.foreignKeys).toHaveLength(2);
  expect(plan).toMatchObject({ ready: false, stages: [], issues: [{ kind: 'cycle', reason: expect.stringContaining('teams, leads') }] });
});

test('overlapping generic ID aliases do not create a cycle between unrelated sheets', () => {
  const plan = planWorkbookImport([
    sheet('Orders', 'id,amount\n1,5\n2,6'),
    sheet('Products', 'external_id,name\n1,Widget\n2,Sprocket')
  ]);
  expect(plan.foreignKeys).toEqual([]);
  expect(plan.issues).toEqual([]);
  expect(plan.ready).toBe(true);
});

test('validates composite foreign keys as tuples (not independent values) and accepts optional references', () => {
  const plan = planWorkbookImport([
    sheet('Sales', 'id,store_region,store_code\n1,West,11\n2,East,11\n3,West,12\n4,East,12\n5,North,11\n6,North,12\n7,,12'),
    sheet('Stores', 'region,code,name\nWest,11,W11\nEast,11,E11\nWest,12,W12\nEast,12,E12\nNorth,11,N11')
  ]);
  expect(plan.foreignKeys).toEqual([expect.objectContaining({
    fromTable: 'sales', toTable: 'stores', matchRatio: 5 / 6,
    compositeColumns: [{ fromColumn: 'store_region', toColumn: 'region' }, { fromColumn: 'store_code', toColumn: 'code' }]
  })]);
  expect(plan.issues).toEqual([expect.objectContaining({ kind: 'foreign_key', sheetName: 'sales', row: 7 })]);
  expect(plan.summary.invalidRows).toBe(1);
  expect(plan.stages[1].rows.at(-1)?.problems).toEqual([]);
  expect(planNormalizedImport({
    ...plan, existingRows: new Map([['stores', [{ region: 'North', code: 12 }]]])
  }).ready).toBe(true);
});

test('does not take a non-unique or unmatched candidate for a foreign key', () => {
  const sales = sheet('Sales', 'region,store_code\nNorth,11\nWest,12');
  expect(detectWorkbookForeignKeys([sales, sheet('Stores', 'code,name\n11,First\n11,Other\n12,Last')])).toEqual([]);
  expect(detectWorkbookForeignKeys([sales, sheet('Stores', 'code,name\n11,First\n13,Other')])).toEqual([]);
});

test('does not infer a foreign key between text IDs and numeric IDs with matching digits', () => {
  const plan = planWorkbookImport([
    sheet('Orders', 'order_id,customer_id\n10,001\n11,002\n12,001'),
    sheet('Customers', 'id,name\n1,Joy\n2,June')
  ]);
  expect(plan.tables.map((table) => table.fields.find((field) =>
    field.name === 'customer_id' || field.name === 'external_id')?.kind)).toEqual(['text', 'decimal']);
  expect(plan.foreignKeys).toEqual([]);
});

test('can use an entity-qualified shared key name and treats ambiguity conservatively', () => {
  const orders = sheet('Orders', 'order_id,customerId\n60,C1\n61,C2\n62,C1');
  const customers = sheet('Customers', 'customer_id,name\nC1,Joy\nC2,June');
  expect(detectWorkbookForeignKeys([orders, customers])).toEqual([expect.objectContaining({
    fromColumn: 'customer_id', toColumn: 'customer_id', toTable: 'customers'
  })]);
  expect(detectWorkbookForeignKeys([orders, customers, customers])).toEqual([]);
});

test('ingests a multi-file table_schema series, using top values when previews are unavailable', () => {
  const customers: TableSchemaArtifact = {
    version: 1, datapackage: { name: 'customers', resources: [{
      name: 'customers-1', title: 'Customers.csv', path: 'Customers.csv', type: 'table',
      schema: { fields: [
        { name: 'ID', type: 'integer', title: 'Customer key', constraints: { required: true, unique: true } },
        { name: 'Enabled', type: 'boolean' }
      ] }
    }] }, profile: {
      'customers-1': { row_count: 3, sampled_rows: 3, fields: { ID: { missing: 0, distinct: 3, top: [1, 2, 3] } } }
    }
  };
  const orders: TableSchemaArtifact = {
    version: 1, datapackage: { name: 'orders', resources: [{
      name: 'orders-1', title: 'Orders', type: 'table', dialect: { header: false },
      schema: { missingValues: ['NA'], fields: [
        { name: 'Customer ID', type: 'integer' }, { name: 'Amount', type: 'number' },
        { name: 'When', type: 'datetime' }, { name: 'Note', type: 'any' }, { name: 'Shift', type: 'time' }
      ] }
    }, {
      name: 'orders-2', title: 'Orders', type: 'table', schema: { fields: [{ name: 'note', type: 'string' }] }
    }] }, profile: {
      'orders-1': { row_count: 20, sampled_rows: 20, preview: [[1, 2.5, '2026-01-01', 'NA', '05:00:00']],
        fields: { 'Customer ID': { missing: 0, distinct: 2, top: [1, 2] } } },
      'orders-2': { row_count: 0, fields: {} }
    }
  };
  const plan = planWorkbookImport([orders, customers]);
  expect(plan).toMatchObject({ previewOnly: true, ready: false, summary: { tableCount: 3, rowCount: 1 } });
  expect(plan.stages.map(({ targetTable }) => targetTable)).toEqual(['orders_2', 'customers', 'orders']);
  expect(plan.foreignKeys).toEqual([expect.objectContaining({
    fromTable: 'orders', toTable: 'customers', confidence: 0.8, reason: expect.stringContaining('sampled')
  })]);
  expect(plan.tables[2].fields[0]).toMatchObject({ name: 'external_id', label: 'Customer key', kind: 'integer', required: true, unique: true });
  expect(plan.stages[2].rows[0]).toMatchObject({
    row: 1, values: { customer_id: 1, amount: '2.5', when: '2026-01-01T00:00:00.000Z', shift: '05:00:00' }
  });
  expect(plan.stages[2].rows[0].values).not.toHaveProperty('note');
});

test('allows no sources and empty sheets and rejects an invalid overlap threshold', () => {
  expect(planWorkbookImport([])).toMatchObject({ ready: false, stages: [], issues: [] });
  expect(planWorkbookImport([
    { name: 'Blank', csv: { header: ['id', 'name'], records: [] } },
    { name: 'Zero', csv: { header: [], records: [] } }
  ]))
    .toMatchObject({ ready: false, stages: [{ rows: [] }, { rows: [] }], issues: [] });
  expect(() => detectWorkbookForeignKeys([], { minMatchRatio: 0 })).toThrow(RangeError);
});

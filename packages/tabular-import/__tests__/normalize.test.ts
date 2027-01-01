import type { ImportTable, SheetTableMapping } from '../src';
import { planNormalizedImport, readCsv, topologicalSortTables } from '../src';

const companies: ImportTable = {
  name: 'companies', label: 'Companies', ownerFields: [],
  fields: [
    { name: 'code', label: 'Code', required: true, kind: 'integer' },
    { name: 'name', label: 'Name', required: true, kind: 'text' }
  ]
};
const contacts: ImportTable = {
  name: 'contacts', label: 'Contacts', ownerFields: [],
  fields: [
    { name: 'name', label: 'Name', required: true, kind: 'text' },
    { name: 'companyCode', label: 'Company code', required: true, kind: 'link' }
  ]
};
const contactMapping: SheetTableMapping = {
  sheetName: 'Contacts', targetTable: 'contacts', table: contacts,
  choice: { table: 'contacts', mapping: ['name', 'companyCode'], dateOrder: 'mdy' },
  foreignKeys: [{ column: 'companyCode', referencesTable: 'companies', referencesColumn: 'code' }]
};
const companyMapping: SheetTableMapping = {
  sheetName: 'Companies', targetTable: 'companies', table: companies,
  choice: { table: 'companies', mapping: ['code', 'name'], dateOrder: 'mdy' }
};
const edge = { fromTable: 'contacts', fromColumn: 'companyCode', toTable: 'companies', toColumn: 'code' };

test('topologically sorts unique input tables with stable independent order and detects cycles', () => {
  expect(topologicalSortTables(['contacts', 'companies', 'notes', 'companies'], [edge]))
    .toEqual(['companies', 'notes', 'contacts']);
  expect(topologicalSortTables([], [])).toEqual([]);
  expect(() => topologicalSortTables(['contacts', 'companies'], [
    edge, { fromTable: 'companies', fromColumn: 'lead', toTable: 'contacts', toColumn: 'name' }
  ])).toThrow(/cycle.*contacts.*companies/i);
});

test('plans parents first and validates children against valid planned rows and existing keys', () => {
  const plan = planNormalizedImport({
    sheets: [
      { name: 'Contacts', csv: readCsv('Name,Company\nAda,1\nBob,2\nCal,3\nDee,4') },
      { name: 'Companies', csv: readCsv('Code,Name\n1,Acme\n3,') }
    ],
    mappings: [contactMapping, companyMapping],
    existingKeys: new Map([['companies', new Map([['code', new Set([2])]])]])
  });
  expect(plan.stages.map((stage) => stage.targetTable)).toEqual(['companies', 'contacts']);
  expect(plan.stages[1].rows[0].values).toEqual({ name: 'Ada', companyCode: 1 });
  expect(plan.stages[1].rows[1].problems).toEqual([]);
  expect(plan.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'row', targetTable: 'companies', row: 3 }),
    expect.objectContaining({ kind: 'foreign_key', targetTable: 'contacts', row: 4, column: 'companyCode' }),
    expect.objectContaining({ kind: 'foreign_key', targetTable: 'contacts', row: 5, column: 'companyCode' })
  ]));
  expect(plan.ready).toBe(false);
  expect(plan.summary).toMatchObject({ sheetCount: 2, tableCount: 2, rowCount: 6, readyRows: 3, invalidRows: 3 });
});

test.each([
  ['first', 'First', true],
  ['last', 'Last', true],
  ['error', 'First', false]
] as const)('extracts parents by their coerced natural keys (%s)', (conflictPolicy, expected, ready) => {
  const plan = planNormalizedImport({
    sheets: [{
      name: 'Contacts',
      csv: readCsv('Name,Company,Company name\nAda,1,First\nBob,01,Last\nCal,2,Second\nDee,2,Second')
    }],
    mappings: [{
      ...contactMapping,
      choice: { ...contactMapping.choice, mapping: ['name', 'companyCode', null] }
    }],
    tables: [companies],
    extractions: [{
      sourceSheet: 'Contacts', targetTable: 'companies', naturalKeyColumns: ['code'],
      columns: { code: 'Company', name: 'Company name' }, conflictPolicy
    }]
  });
  expect(plan.ready).toBe(ready);
  expect(plan.stages.map(({ targetTable, rows }) => [targetTable, rows.length]))
    .toEqual([['companies', 2], ['contacts', 4]]);
  expect(plan.stages[0].rows.map((row) => row.values)).toEqual([
    { code: 1, name: expected }, { code: 2, name: 'Second' }
  ]);
  expect(plan.summary.extractedRows).toBe(2);
  expect(plan.issues.map(({ kind }) => kind)).toEqual(ready ? [] : ['extraction_conflict']);
});

test('preserves a composite natural key without collisions and reports incomplete keys', () => {
  const plan = planNormalizedImport({
    sheets: [{
      name: 'Orders',
      csv: readCsv('Region,Code,Description\n"A,B",C,First\nA,"B,C",Second\nA,,Unknown')
    }],
    mappings: [],
    extractions: [{
      sourceSheet: 'Orders', targetTable: 'locations', naturalKeyColumns: ['region', 'code'],
      columns: { region: 'Region', code: 'Code', description: 'Description' }
    }]
  });
  expect(plan.stages[0].rows.map(({ values }) => values)).toEqual([
    { region: 'A,B', code: 'C', description: 'First' }, { region: 'A', code: 'B,C', description: 'Second' }
  ]);
  expect(plan.issues).toEqual([expect.objectContaining({ kind: 'extraction', row: 4, column: 'code' })]);
  expect(plan.ready).toBe(false);
});

test.each([
  ['13/04/2024', undefined, '2024-04-13'],
  ['04/05/2024', 'dmy', '2024-05-04']
] as const)('plans a typed date for an extraction-only sheet (%s, %s)', (value, dateOrder, expected) => {
  const plan = planNormalizedImport({
    sheets: [{ name: 'Orders', csv: readCsv(`Code,Start date\n1,${value}`) }],
    mappings: [],
    tables: [{
      ...companies,
      fields: [
        companies.fields[0],
        { name: 'startDate', label: 'Start date', kind: 'date', required: true }
      ]
    }],
    extractions: [{
      sourceSheet: 'Orders', targetTable: 'companies', naturalKeyColumns: ['code'],
      columns: { code: 'Code', startDate: 'Start date' }, dateOrder
    }]
  });
  expect(plan.ready).toBe(true);
  expect(plan.stages[0].rows[0].values).toEqual({ code: 1, startDate: expected });
});

test('reports configuration and dependency failures as plan issues; empty plans are not ready', () => {
  const empty = planNormalizedImport({ sheets: [], mappings: [] });
  expect(empty).toMatchObject({ ready: false, issues: [], stages: [], summary: { rowCount: 0 } });
  expect(planNormalizedImport({ sheets: [], mappings: [contactMapping] }).issues)
    .toEqual([expect.objectContaining({ kind: 'mapping', sheetName: 'Contacts' })]);
  const cycle = planNormalizedImport({
    sheets: [], mappings: [contactMapping, companyMapping],
    foreignKeys: [{ fromTable: 'companies', fromColumn: 'name', toTable: 'contacts', toColumn: 'name' }]
  });
  expect(cycle).toMatchObject({ ready: false, stages: [], issues: [expect.objectContaining({ kind: 'cycle' })] });
});

test('merges blank repeated required parent cells alongside a complete row when mergePartialValues is enabled', () => {
  const plan = planNormalizedImport({
    sheets: [{
      name: 'Contacts',
      csv: readCsv('Name,Company,Company name\nAda,1,Acme\nBob,1,\nCal,2,\nDee,2,Umbra')
    }],
    mappings: [{
      ...contactMapping,
      choice: { ...contactMapping.choice, mapping: ['name', 'companyCode', null] }
    }],
    tables: [companies],
    extractions: [{
      sourceSheet: 'Contacts', targetTable: 'companies', naturalKeyColumns: ['code'],
      columns: { code: 'Company', name: 'Company name' }, mergePartialValues: true
    }]
  });
  expect(plan.ready).toBe(true);
  expect(plan.issues).toEqual([]);
  expect(plan.rejectedRows).toEqual([]);
  expect(plan.stages.map(({ targetTable, rows }) => [targetTable, rows.length]))
    .toEqual([['companies', 2], ['contacts', 4]]);
  expect(plan.stages[0].rows.map((row) => row.values)).toEqual([
    { code: 1, name: 'Acme' }, { code: 2, name: 'Umbra' }
  ]);
  expect(plan.summary).toMatchObject({ extractedRows: 2, readyRows: 6, invalidRows: 0 });
});

test('merges complementary partial parent rows before validating required fields', () => {
  const customers: ImportTable = {
    name: 'customers', label: 'Customers', ownerFields: [],
    fields: [
      { name: 'email', label: 'Email', required: true, kind: 'text' },
      { name: 'name', label: 'Name', required: true, kind: 'text' },
      { name: 'phone', label: 'Phone', required: true, kind: 'text' }
    ]
  };
  const orders: ImportTable = {
    name: 'orders', label: 'Orders', ownerFields: [],
    fields: [
      { name: 'orderNo', label: 'Order number', required: true, kind: 'text' },
      { name: 'customerEmail', label: 'Customer email', required: true, kind: 'link' }
    ]
  };
  const plan = planNormalizedImport({
    sheets: [{
      name: 'Orders',
      csv: readCsv('Order,Email,Name,Phone\nO1,ada@example.com,Ada,\nO2,ada@example.com,,555-0100')
    }],
    mappings: [{
      sheetName: 'Orders', targetTable: 'orders', table: orders,
      choice: { table: 'orders', mapping: ['orderNo', 'customerEmail', null, null], dateOrder: 'mdy' },
      foreignKeys: [{ column: 'customerEmail', referencesTable: 'customers', referencesColumn: 'email' }]
    }],
    tables: [customers],
    extractions: [{
      sourceSheet: 'Orders', targetTable: 'customers', naturalKeyColumns: ['email'],
      columns: { email: 'Email', name: 'Name', phone: 'Phone' }, mergePartialValues: true
    }]
  });
  expect(plan.ready).toBe(true);
  expect(plan.issues).toEqual([]);
  expect(plan.rejectedRows).toEqual([]);
  expect(plan.stages[0].rows.map((row) => row.values)).toEqual([
    { email: 'ada@example.com', name: 'Ada', phone: '555-0100' }
  ]);
  expect(plan.stages[1].rows.map((row) => row.problems)).toEqual([[], []]);
  expect(plan.summary).toMatchObject({ extractedRows: 1, readyRows: 3, invalidRows: 0 });
});

test('accepts required json fields whose parsed value is empty string or null when merging partial rows', () => {
  const configs: ImportTable = {
    name: 'configs', label: 'Configs', ownerFields: [],
    fields: [
      { name: 'key', label: 'Key', required: true, kind: 'text' },
      { name: 'payload', label: 'Payload', required: true, kind: 'json' }
    ]
  };
  const plan = planNormalizedImport({
    sheets: [{
      name: 'Configs',
      csv: readCsv('Key,Payload\nk1,""""""\nk1,\nk2,null\nk2,')
    }],
    mappings: [],
    tables: [configs],
    extractions: [{
      sourceSheet: 'Configs', targetTable: 'configs', naturalKeyColumns: ['key'],
      columns: { key: 'Key', payload: 'Payload' }, mergePartialValues: true
    }]
  });
  expect(plan.ready).toBe(true);
  expect(plan.issues).toEqual([]);
  expect(plan.stages[0].rows.map((row) => row.values)).toEqual([
    { key: 'k1', payload: '' },
    { key: 'k2', payload: null }
  ]);
});

test('still reports missing required fields after merging and missing keys before merging', () => {
  const customers: ImportTable = {
    name: 'customers', label: 'Customers', ownerFields: [],
    fields: [
      { name: 'email', label: 'Email', required: true, kind: 'text' },
      { name: 'name', label: 'Name', required: true, kind: 'text' },
      { name: 'phone', label: 'Phone', required: true, kind: 'text' }
    ]
  };
  const orders: ImportTable = {
    name: 'orders', label: 'Orders', ownerFields: [],
    fields: [
      { name: 'orderNo', label: 'Order number', required: true, kind: 'text' },
      { name: 'customerEmail', label: 'Customer email', required: true, kind: 'link' }
    ]
  };
  const plan = planNormalizedImport({
    sheets: [{
      name: 'Orders',
      csv: readCsv('Order,Email,Name,Phone\nO1,ada@example.com,Ada,\nO2,ada@example.com,,\nO3,,Bob,555-0200')
    }],
    mappings: [{
      sheetName: 'Orders', targetTable: 'orders', table: orders,
      choice: { table: 'orders', mapping: ['orderNo', 'customerEmail', null, null], dateOrder: 'mdy' },
      foreignKeys: [{ column: 'customerEmail', referencesTable: 'customers', referencesColumn: 'email' }]
    }],
    tables: [customers],
    extractions: [{
      sourceSheet: 'Orders', targetTable: 'customers', naturalKeyColumns: ['email'],
      columns: { email: 'Email', name: 'Name', phone: 'Phone' }, mergePartialValues: true
    }]
  });
  expect(plan.ready).toBe(false);
  expect(plan.stages[0].rows).toEqual([]);
  expect(plan.rejectedRows).toEqual(expect.arrayContaining([
    { targetTable: 'customers', values: { email: 'ada@example.com', name: 'Ada' } },
    { targetTable: 'customers', values: { name: 'Bob', phone: '555-0200' } }
  ]));
  expect(plan.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'row', targetTable: 'customers', row: 2, column: 'Phone', reason: 'Phone is empty.' }),
    expect.objectContaining({ kind: 'row', targetTable: 'customers', row: 4, column: 'Email', reason: 'Email is empty.' }),
    expect.objectContaining({ kind: 'foreign_key', targetTable: 'orders', row: 2, column: 'customerEmail' }),
    expect.objectContaining({ kind: 'foreign_key', targetTable: 'orders', row: 3, column: 'customerEmail' })
  ]));
  expect(plan.summary.extractedRows).toBe(0);
});

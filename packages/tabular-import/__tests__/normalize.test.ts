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

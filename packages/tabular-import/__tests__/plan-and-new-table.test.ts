import type { ImportChoice, ImportTable, LinkIndex, NewTable } from '../src';
import {
  dateOrderOf, distinctLinkValues, errorReportCsv, guessType, mappingOfNewTable, missingRequired,
  newImportTable, newTableProblem, planRows, proposalView, proposeColumns, readCsv, tableName, tableNameOfFile,
  tidyNewTable
} from '../src';

const table: ImportTable = {
  name: 'contacts', label: 'Contacts', ownerFields: ['ownerId'],
  fields: [
    { name: 'name', label: 'Name', required: true, kind: 'text' },
    { name: 'companyId', label: 'Company', required: false, kind: 'link', link: { table: 'companies', labelField: 'name' } },
    { name: 'dueOn', label: 'Due on', required: false, kind: 'date' }
  ]
};
const choice: ImportChoice = { table: table.name, mapping: ['name', 'companyId', 'dueOn'], dateOrder: 'dmy' };
const links: LinkIndex = new Map([['companyId', new Map([['Acme', ['42']], ['Many', ['1', '2']]])]]);

test('plans coerced rows and reports absent, ambiguous and surplus cells by source row', () => {
  const csv = readCsv('Name,Firm,Due\nAda, Acme ,13/04/24\n,Many,bad,extra\nBob,Acme,\nCal,Missing,\nDee,,');
  expect(distinctLinkValues(csv, table, choice)).toEqual(new Map([['companyId', ['Acme', 'Many', 'Missing']]]));
  const rows = planRows(csv, table, choice, links);
  expect(rows[0].values).toEqual({ name: 'Ada', companyId: '42', dueOn: '2024-04-13' });
  expect(rows[1].problems.map(({ columnIndex }) => columnIndex)).toEqual([-1, 0, 1, 2]);
  expect(rows[1].problems[2].reason).toMatch(/More than one/);
  expect(rows[3].problems[0].reason).toMatch(/No company/);
  expect(rows[4].values).toEqual({ name: 'Dee' });
  expect(dateOrderOf(csv, table, choice)).toEqual({ order: 'dmy', question: null });

  const view = proposalView({ csv, fileName: 'contacts.tsv', table, tables: [], choice, links });
  expect(view).toMatchObject({ ready: 3, problemRows: 2, ownerNote: true, file: { rows: 5 } });
  expect(view.preview[0].row).toBe(3);
  expect(view.columns[1]).toMatchObject({ field: 'companyId', suggested: true });
  expect(missingRequired(table, { ...choice, mapping: [null] })).toEqual(['Name']);
  expect(planRows({ header: [], records: [] }, table, choice)).toEqual([]);
});

test('suggests stable names and inferred types without treating identifiers as numbers', () => {
  const csv = readCsv('ID,ID,Name,Opt in,Email\n001,42,Ada,yes,ada@example.com');
  expect(tableNameOfFile('Contacts-100.csv')).toBe('contacts');
  expect(guessType([])).toBe('text');
  expect(guessType(['13/04/24', '14/04/24'])).toBe('date');
  const columns = proposeColumns(csv);
  expect(columns).toEqual([
    { name: 'external_id', type: 'text' }, { name: 'external_id_2', type: 'number' },
    { name: 'name', type: 'text' }, { name: 'opt_in', type: 'yes_no' }, { name: 'email', type: 'email' }
  ]);
  const newTable: NewTable = { tableName: 'Contacts', databaseName: null, columns };
  expect(newTableProblem(newTable, 5)).toMatch(/Use “contacts”/);
  const tidied = tidyNewTable(newTable);
  expect(newTableProblem(tidied, 5)).toBeNull();
  expect(newTableProblem(tidied, 3)).toMatch(/do not fit/);
  expect(mappingOfNewTable(tidied)).toEqual(['external_id', 'external_id_2', 'name', 'opt_in', 'email']);
  expect(newImportTable({ ...tidied, columns: [{ name: 'code', type: 'text', unique: true }] }).fields[0])
    .toMatchObject({ kind: 'text', required: false, unique: true });
});

test('deduplicates maximum-length names without re-truncating them on validation', () => {
  const longName = 'a'.repeat(40);
  const stem = 'b'.repeat(37);
  const nameWithSeparator = `${stem}_cd`;
  const columns = proposeColumns({
    header: [longName, longName, longName, nameWithSeparator, nameWithSeparator],
    records: []
  });
  expect(columns.map((column) => column?.name)).toEqual([
    longName, `${'a'.repeat(38)}_2`, `${'a'.repeat(38)}_3`, nameWithSeparator, `${stem}_2`
  ]);
  const name = tableName(longName, new Set([longName, `${'a'.repeat(38)}_2`]));
  expect(name).toBe(`${'a'.repeat(38)}_3`);
  const newTable: NewTable = { tableName: name, databaseName: null, columns };
  expect(tidyNewTable(newTable)).toEqual(newTable);
  expect(newTableProblem(newTable, 5)).toBeNull();
});

test('exports failed rows with row, original cells and reason', () => {
  const csv = errorReportCsv({
    outcome: 'done', table: 'contacts', tableLabel: 'Contacts', fileName: 'contacts.csv',
    total: 1, added: 0, header: ['Name', 'Email'], notSent: 0,
    failures: [{ row: 4, reason: 'Invalid', column: 'Email', cells: ['=1'] }]
  });
  expect(readCsv(csv)).toEqual({
    header: ['Row', 'Name', 'Email', 'Problem'],
    records: [{ row: 2, fields: ['4', "'=1", '', 'Email: Invalid'] }]
  });
});

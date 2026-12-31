import {
  checkLinkMatches, checkMapping, duplicateProblem, failedRowsOf, findTable, type ImportChoice, type ImportTable,
  numberedName, planRows, proposalView, readCsv
} from '../src';

const table: ImportTable = {
  name: 'contact', label: 'Contact List', ownerFields: ['ownerId'],
  uniqueConstraints: [{ name: 'CONTACT_OWNER_NAME_KEY', columns: ['ownerId', 'name'] }],
  fields: [
    { name: 'name', label: 'Name', kind: 'text', required: true },
    {
      name: 'companyId', label: 'Company', kind: 'link', required: true,
      link: { table: 'company', labelField: 'name' },
      linkOptions: [{ name: 'name', label: 'Name' }, { name: 'code', label: 'Company Code' }]
    }
  ]
};
const choice: ImportChoice = { table: table.name, mapping: ['name', 'companyId'], dateOrder: 'mdy' };

test('finds a table by normalized name or label and reports available tables on failure', () => {
  expect(findTable([table], 'CONTACT')).toBe(table);
  expect(findTable([table], 'contact_list')).toBe(table);
  expect(() => findTable([table], 'other')).toThrow('The tables are: Contact List.');
  expect(() => findTable([], 'other')).toThrow('The tables are: none.');
});

test('checks the mapping width, distinct targets and known option names', () => {
  const csv = readCsv('Name,Company\nAda,CO1');
  expect(() => checkMapping(csv, table, ['name', null])).not.toThrow();
  expect(() => checkMapping({ header: [], records: [] }, table, [])).not.toThrow();
  for (const mapping of [['name'], ['name', 'name'], ['name', 'unknown']]) {
    expect(() => checkMapping(csv, table, mapping)).toThrow('The column mapping does not fit this table.');
  }
  expect(() => checkLinkMatches(table)).not.toThrow();
  expect(() => checkLinkMatches(table, { companyId: 'code' })).not.toThrow();
  expect(() => checkLinkMatches(table, { companyId: 'unknown' })).toThrow('“unknown” is not a link match option for “companyId”.');
  expect(() => checkLinkMatches(table, { name: 'code' })).toThrow('“code” is not a link match option for “name”.');
});

test('validates duplicate options against mapped and owner columns', () => {
  expect(duplicateProblem({}, table, choice)).toBeUndefined();
  expect(duplicateProblem({ duplicateMode: 'skip' }, table, choice)).toBeUndefined();
  expect(duplicateProblem({ duplicateMode: 'upsert' }, table, choice)).toMatch(/Choose match-key columns/);
  const matchKey = { columns: ['name', 'ownerId'], constraint: 'CONTACT_OWNER_NAME_KEY' };
  expect(duplicateProblem({ duplicateMode: 'upsert', matchKey }, table, choice)).toBeUndefined();
  expect(duplicateProblem({ duplicateMode: 'skip', matchKey: { columns: ['unknown'] } }, table, choice))
    .toMatch(/must be filled/);
  expect(duplicateProblem({ duplicateMode: 'skip', matchKey: { ...matchKey, columns: ['name'] } }, table, choice))
    .toMatch(/constraint does not match/);
});

test('increments only a numeric suffix and reports only failed rows with their sampled cells', () => {
  expect(numberedName('people')).toBe('people-2');
  expect(numberedName('people-12')).toBe('people-13');
  expect(numberedName('people-old')).toBe('people-old-2');
  const csv = readCsv('Name,Company\nAda,Known\n,Missing');
  const rows = planRows(csv, table, choice, new Map([['companyId', new Map([['Known', ['1']]])]]));
  expect(failedRowsOf([])).toEqual([]);
  expect(failedRowsOf(rows)).toEqual([
    { row: 3, column: 'Name', reason: 'Name is empty. Company: No company named “Missing”.', cells: ['', 'Missing'] }
  ]);
});

test('uses the selected link key in preview problems without rewriting other cell problems', () => {
  const csv = readCsv('Name,Company\nAda,CO0\nBo,CO2\nCy,');
  const links = new Map([['companyId', new Map([['CO2', ['1', '2']]])]]);
  const input = { csv, fileName: 'contacts.csv', table, tables: [table], links };
  const linkMatches = { companyId: 'code' };
  const view = proposalView({ ...input, choice: { ...choice, linkMatches } });
  const reasons = ['No company with company code “CO0”.', 'More than one company has company code “CO2”.', 'Company is empty.'];
  expect(view.linkMatches).toEqual(linkMatches);
  expect(view.problems.map(({ reason }) => reason)).toEqual(reasons);
  expect(view.preview.map(({ cells }) => cells[1].problem)).toEqual(reasons);
  expect(proposalView({ ...input, choice }).problems[0].reason).toBe('No company named “CO0”.');
  expect(proposalView({ ...input, choice: { ...choice, linkMatches: { companyId: 'name' } } }).problems[0].reason)
    .toBe('No company named “CO0”.');
});

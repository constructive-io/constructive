import { type ImportTable, type LinkIndex, planWorkbook, readCsv, type WorkbookSheet } from '../src';

const companies: ImportTable = {
  name: 'company', label: 'Companies', ownerFields: [],
  fields: [
    { name: 'id', label: 'ID', kind: 'uuid', required: false, primaryKey: true },
    { name: 'name', label: 'Name', kind: 'text', required: true },
    { name: 'code', label: 'Code', kind: 'text', required: false }
  ]
};
const contacts: ImportTable = {
  name: 'contact', label: 'Contacts', ownerFields: [],
  fields: [
    { name: 'name', label: 'Name', kind: 'text', required: true },
    {
      name: 'companyId', label: 'Company', kind: 'link', required: false,
      link: { table: 'company', labelField: 'name', keyField: 'id' },
      linkOptions: [{ name: 'code', label: 'Code' }]
    },
    { name: 'joinedOn', label: 'Joined on', kind: 'date', required: false }
  ]
};
const sheet = (name: string, text: string, extra: Partial<WorkbookSheet> = {}): WorkbookSheet =>
  ({ name, csv: readCsv(text), ...extra });
const noLinks = async (): Promise<LinkIndex> => new Map();

test('infers joins between existing tables and loads stored keys alongside workbook parents', async () => {
  const child = sheet('contacts.csv', 'Name,Company Code\nAda,A1\nEmma,E1\nBen,B2\nCara,C3\nDan,D4');
  const parent = sheet('companies.csv', 'Name,Code\nAlpha,A1\nBeta,B2\nGamma,C3\nDelta,D4');
  const links: LinkIndex = new Map([['companyId', new Map([['E1', ['stored']]])]]);
  const loadLinks = jest.fn().mockResolvedValueOnce(links).mockResolvedValueOnce(new Map());
  const { plan, matched, conflict } = await planWorkbook([contacts, companies], { sheets: [child, parent] }, { loadLinks });

  expect(matched[0].mapping).toEqual(['name', 'companyId']);
  expect(loadLinks).toHaveBeenCalledWith(contacts, child.csv, expect.objectContaining({ linkMatches: { companyId: 'code' } }));
  expect(links.has('companyId')).toBe(true);
  expect(conflict).toBeUndefined();
  expect(plan.stages.map(({ targetTable }) => targetTable)).toEqual(['company', 'contact']);
  expect(plan.foreignKeys).toEqual([
    { fromTable: 'contact', fromColumn: 'companyId', toTable: 'company', toColumn: 'code' }
  ]);
  expect(plan.summary.readyRows).toBe(9);
  expect(plan.ready).toBe(true);

  const skipped = await planWorkbook([contacts, companies], {
    sheets: [{ ...child, proposed: new Map([['companycode', null]]) }, parent]
  }, { loadLinks: noLinks });
  expect(skipped.matched[0].mapping).toEqual(['name', null]);
  expect(skipped.plan.foreignKeys).toEqual([]);
});

test('refuses ambiguous parent values and reports conflicting keys across sheets', async () => {
  const child = sheet('contacts.csv', 'Name,Company\nAda,Alpha');
  const parent = sheet('companies.csv', 'Name,Code\nAlpha,A1');
  const ambiguous = await planWorkbook([contacts, companies], { sheets: [child, parent] }, {
    loadLinks: async (table) => table === contacts
      ? new Map([['companyId', new Map([['Alpha', ['stored']]])]])
      : new Map()
  });
  const reason = 'More than one Companies record matches “Alpha”.';
  expect(ambiguous.plan.stages[1].rows[0].problems).toMatchObject([{ column: 'Company', reason }]);
  expect(ambiguous.plan.issues).toMatchObject([{ kind: 'row', sheetName: 'Contacts', targetTable: 'contact', reason }]);
  expect(ambiguous.plan.summary).toMatchObject({ readyRows: 1, invalidRows: 1 });
  expect(ambiguous.plan.ready).toBe(false);

  const other = sheet('more.csv', 'Name,Company\nEmma,A1', { table: 'Contact' });
  const { matched, conflict, plan } = await planWorkbook([contacts, companies], {
    sheets: [parent, child, other]
  }, { loadLinks: noLinks });
  expect(matched.map(({ name }) => name)).toEqual(['Companies', 'Contacts', 'Contacts 2']);
  expect(conflict).toBe('“contacts.csv” and “more.csv” name company in “companyId” by different keys. Use one key, or import them separately.');
  expect(plan.foreignKeys).toEqual([]);
});

test('keeps a foreign key that targets a non-primary column, using the host primary key override', async () => {
  const sheets = [
    sheet('contacts.csv', 'Name,Company\nAda,A1'),
    sheet('companies.csv', 'Name,Code\nAlpha,A1')
  ];
  const primaryKeyOf = jest.fn().mockReturnValue('code');
  const { plan } = await planWorkbook([contacts, companies], { sheets }, { loadLinks: noLinks, primaryKeyOf });
  expect(primaryKeyOf).toHaveBeenCalledWith('company');
  expect(plan.foreignKeys).toMatchObject([{ toColumn: 'id', idColumn: null }]);
  const defaultPlan = await planWorkbook([contacts, companies], { sheets }, { loadLinks: noLinks });
  expect(defaultPlan.plan.foreignKeys).toMatchObject([{ toColumn: 'code' }]);
  expect(defaultPlan.plan.foreignKeys[0].idColumn).toBeUndefined();
});

test('keeps a UUID reference to a stored row when no sheet contains its key', async () => {
  const id = '83f47797-d949-4d49-90ff-9e18da840bf1';
  const { plan } = await planWorkbook([contacts, companies], {
    sheets: [sheet('contacts.csv', `Name,Company\nAda,${id}`), sheet('companies.csv', 'Name\nAlpha')]
  }, {
    loadLinks: async (table) => table === contacts ? new Map([['companyId', new Map([[id, [id]]])]]) : new Map()
  });
  expect(plan.foreignKeys).toEqual([]);
  expect(plan.stages[0].rows[0].values.companyId).toBe(id);
});

test('uses picked date order only on ambiguous sheets and respects an explicit request', async () => {
  const ambiguous = sheet('contacts.csv', 'Name,Joined On\nAda,03/04/2026');
  const clear = sheet('more.csv', 'Name,Joined On\nBo,04/13/2026', { table: 'contact' });
  const options = { loadLinks: noLinks, pickedDateOrder: 'dmy' as const };
  const { plan, dateOrder, dateQuestion } = await planWorkbook([contacts], { sheets: [ambiguous, clear] }, options);
  expect(dateQuestion).toBe('03/04/2026');
  expect(dateOrder).toBe('dmy');
  expect(plan.stages[0].rows.map(({ values }) => values.joinedOn)).toEqual(['2026-04-03', '2026-04-13']);
  const explicit = await planWorkbook([contacts], { sheets: [ambiguous], dateOrder: 'mdy' }, options);
  expect(explicit.dateQuestion).toBeUndefined();
  expect(explicit.plan.stages[0].rows[0].values.joinedOn).toBe('2026-03-04');
});

test('handles empty input and reports destination and lookup failures', async () => {
  const loadLinks = jest.fn(noLinks);
  const empty = await planWorkbook([], { sheets: [] }, { loadLinks });
  expect(empty.matched).toEqual([]);
  expect(empty.plan.stages).toEqual([]);
  expect(empty.plan.ready).toBe(false);
  expect(loadLinks).not.toHaveBeenCalled();
  await expect(planWorkbook([contacts], { sheets: [sheet('unknown.csv', 'Name\nAda')] }, { loadLinks }))
    .rejects.toThrow('No table is clear for “unknown.csv”.');
  await expect(planWorkbook([contacts, { ...contacts, name: 'other' }], {
    sheets: [sheet('contacts.csv', 'Name\nAda')]
  }, { loadLinks })).rejects.toThrow('No table is clear for “contacts.csv”.');
  expect(loadLinks).not.toHaveBeenCalled();
  await expect(planWorkbook([contacts], { sheets: [sheet('contacts.csv', 'Name\nAda')] }, {
    loadLinks: jest.fn().mockRejectedValue(new Error('Lookup unavailable'))
  })).rejects.toThrow('Lookup unavailable');
});

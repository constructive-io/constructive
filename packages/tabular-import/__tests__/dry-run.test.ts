import { type DryRunInput, type ImportTable, type PlannedRow, previewDuplicates, readCsv } from '../src';

const row = (number: number, values: PlannedRow['values'], problems: PlannedRow['problems'] = []): PlannedRow =>
  ({ row: number, values, cells: [], problems });

test.each(['fail', 'skip', 'upsert'] as const)('previews database and intra-file conflicts in %s mode', async (duplicateMode) => {
  const lookupExisting = jest.fn(async () => [{ region: 'EU', id: 0, name: 'Old', note: 'Keep' }, null]);
  const result = await previewDuplicates({
    rows: [
      row(2, { region: 'EU', id: 0, name: 'New', note: 'Ignore' }),
      row(3, { region: 'US', id: 0, name: 'First' }),
      row(4, { region: 'US', id: 0, name: 'Second' }),
      row(5, { region: 'US', id: 0, name: 'Second' }),
      row(6, { region: 'US', id: ' ' }),
      row(7, { region: 'EU', id: 1 }, [{ row: 7, column: 'Name', columnIndex: 2, value: '', reason: 'Invalid name.' }])
    ],
    duplicateMode, matchKey: { columns: ['region', 'id'] }, updateColumns: ['name', 'region'], lookupExisting
  });
  expect(lookupExisting).toHaveBeenCalledWith([{ region: 'EU', id: 0 }, { region: 'US', id: 0 }]);
  const conflict = duplicateMode === 'upsert' ? 'update' : duplicateMode;
  expect(result.rows.map(({ action }) => action)).toEqual([
    conflict, 'insert', conflict, conflict, duplicateMode === 'upsert' ? 'fail' : 'insert', 'fail'
  ]);
  expect(result).toMatchObject({
    total: 6, toInsert: duplicateMode === 'upsert' ? 1 : 2, toUpdate: duplicateMode === 'upsert' ? 3 : 0,
    toSkip: duplicateMode === 'skip' ? 3 : 0, toFail: { fail: 4, skip: 1, upsert: 2 }[duplicateMode]
  });
  if (duplicateMode === 'upsert') expect(result.rows[4].reason).toContain('id');
  expect(result.rows[5].reason).toBe('Invalid name.');
  if (duplicateMode === 'upsert') {
    expect(result.rows[0]).toMatchObject({ changed: true, diff: [{ column: 'name', before: 'Old', after: 'New' }] });
    expect(result.rows[2]).toMatchObject({ changed: true, diff: [{ column: 'name', before: 'First', after: 'Second' }] });
    expect(result.rows[3]).toMatchObject({ changed: false, diff: [] });
  }
});

test.each(['fail', 'skip', 'upsert'] as const)('handles blank and missing nullable CSV match keys in %s mode', async (duplicateMode) => {
  const table: ImportTable = {
    name: 'people', label: 'People', ownerFields: [],
    fields: [
      { name: 'name', label: 'Name', kind: 'text', required: true },
      { name: 'email', label: 'Email', kind: 'email', required: false }
    ]
  };
  const lookupExisting = jest.fn(async (): ReturnType<DryRunInput['lookupExisting']> => [null]);
  const result = await previewDuplicates({
    csv: readCsv('name,email\nJules,  \nLian\nEli,new@example.com'),
    table, choice: { table: 'people', mapping: ['name', 'email'], dateOrder: 'mdy' },
    duplicateMode, matchKey: { columns: ['email'] }, lookupExisting
  });
  const nullable = duplicateMode === 'upsert' ? 'fail' : 'insert';
  expect(result.rows.map(({ action }) => action)).toEqual([nullable, nullable, 'insert']);
  expect(lookupExisting).toHaveBeenCalledWith([{ email: 'new@example.com' }]);
});

test('does not treat a missing non-nullable match key as an insert', async () => {
  const table: ImportTable = {
    name: 'people', label: 'People', ownerFields: [],
    fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }]
  };
  const result = await previewDuplicates({
    rows: [row(2, {})], table, duplicateMode: 'skip',
    matchKey: { columns: ['email'] }, lookupExisting: async () => []
  });
  expect(result.rows).toEqual([expect.objectContaining({ action: 'fail', reason: expect.stringContaining('email') })]);
});

test('plans CSV rows and protects owner and primary columns from updates', async () => {
  const table: ImportTable = {
    name: 'people', label: 'People', ownerFields: ['owner'],
    fields: [
      { name: 'id', label: 'ID', kind: 'integer', required: true, primaryKey: true },
      { name: 'email', label: 'Email', kind: 'email', required: true },
      { name: 'owner', label: 'Owner', kind: 'text', required: false }
    ]
  };
  const result = await previewDuplicates({
    csv: readCsv('id,email,owner\n1,person@example.com,new\n2,invalid,'),
    table, choice: { table: 'people', mapping: ['id', 'email', 'owner'], dateOrder: 'mdy' },
    duplicateMode: 'upsert', matchKey: { columns: ['email'] },
    lookupExisting: async () => [{ id: 9, email: 'person@example.com', owner: 'old' }]
  });
  expect(result.rows.map(({ action }) => action)).toEqual(['skip', 'fail']);
});

test('does not query on empty input or without usable keys', async () => {
  const lookupExisting = jest.fn<ReturnType<DryRunInput['lookupExisting']>, Parameters<DryRunInput['lookupExisting']>>(
    async () => []
  );
  const input: Pick<DryRunInput, 'duplicateMode' | 'matchKey' | 'lookupExisting'> = {
    duplicateMode: 'fail', matchKey: { columns: [] }, lookupExisting
  };
  expect(await previewDuplicates({ ...input, rows: [] })).toEqual({
    total: 0, toInsert: 0, toUpdate: 0, toSkip: 0, toFail: 0, rows: []
  });
  expect(await previewDuplicates({ ...input, rows: [row(2, { id: 1 })] })).toMatchObject({ toFail: 1 });
  expect(lookupExisting).not.toHaveBeenCalled();
});

test('rejects failed or misaligned lookups instead of inventing results', async () => {
  const input = { rows: [row(2, { id: 1 })], duplicateMode: 'skip' as const, matchKey: { columns: ['id'] } };
  await expect(previewDuplicates({ ...input, lookupExisting: async () => [] })).rejects.toThrow('per requested key');
  await expect(previewDuplicates({ ...input, lookupExisting: async () => { throw new Error('offline'); } })).rejects.toThrow('offline');
});

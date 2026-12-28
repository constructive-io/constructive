import { type CsvTable, inferNormalization, planInferredNormalization, planNormalizedImport, readCsv } from '../src';

const emptySheet = (header: string[]): CsvTable => ({ header, records: [] });

test('extracts multiple entities and leaves their keys in the child', () => {
  const csv = readCsv('Order ID,Company ID,Company Name,Customer ID,Customer Name,Amount,Status\n'
    + '1,C1,Acme,U1,Joy,5,open\n2,C1,Acme,U2,June,6,open\n'
    + '3,C2,Umbra,U1,Joy,7,closed\n4,C2,Umbra,U2,June,8,closed');
  const inference = inferNormalization(csv, { sheetName: 'Orders' });
  expect(inference.child.choice.mapping).toEqual(['order_id', 'company_id', null, 'customer_id', null, 'amount', 'status']);
  const plan = planNormalizedImport(inference.input);
  expect(plan.stages.map(({ targetTable }) => targetTable)).toEqual(['customer', 'company', 'orders']);
  expect(plan.ready).toBe(true);
  expect(plan.summary).toMatchObject({ rowCount: 8, extractedRows: 4 });
});

test('uses a composite parent key when neither component determines the parent attribute', () => {
  const csv = readCsv('sale,store_region,store_code,store_name\n'
    + '1,West,7,W7\n2,West,7,W7\n3,West,8,W8\n4,West,8,W8\n'
    + '5,East,7,E7\n6,East,7,E7\n7,East,8,E8\n8,East,8,E8');
  const { parents, input } = inferNormalization(csv, { sheetName: 'Sales' });
  expect(parents[0].extraction.naturalKeyColumns).toEqual(['store_code', 'store_region']);
  expect(parents[0].foreignKey.compositeColumns).toEqual([
    { fromColumn: 'store_code', toColumn: 'store_code' }, { fromColumn: 'store_region', toColumn: 'store_region' }
  ]);
  expect(planNormalizedImport(input)).toMatchObject({ ready: true, summary: { extractedRows: 4 } });
});

test('reports missing and conflicting cells while combining partial parents', () => {
  const csv = readCsv('order,company_id,company_name,company_city\n'
    + '1,C1,Acme,\n2,C1,,Boston\n3,C1,Acme,Boston\n4,C1,Typo,Boston\n5,,Unknown,Denver');
  const options = { maxConflictRatio: 0.34, conflictPolicy: 'first' as const };
  const { parents, input } = inferNormalization(csv, options);
  expect(parents[0].dirtyCells).toEqual(expect.arrayContaining([
    { row: 2, column: 'company_city', kind: 'missing_attribute' },
    { row: 5, column: 'company_name', kind: 'conflict' },
    { row: 6, column: 'company_id', kind: 'missing_key' }
  ]));
  const plan = planNormalizedImport(input);
  expect(plan.stages[0].rows[0].values).toEqual({ company_id: 'C1', company_name: 'Acme', company_city: 'Boston' });
  expect(plan.issues).toEqual([expect.objectContaining({ kind: 'row', row: 6 })]);
  const strict = planInferredNormalization(csv, { maxConflictRatio: 0.34 });
  expect(strict.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'extraction_conflict', row: 5 })]));
  const last = planInferredNormalization(csv, { ...options, conflictPolicy: 'last' });
  expect(last.stages[0].rows[0].values.company_name).toBe('Typo');
});

test.each([
  emptySheet([]),
  emptySheet(['company_id', 'company_name']),
  readCsv('company_id,company_name\n1,Acme'),
  readCsv('company_id,company_name\n1,Acme\n2,Umbra'),
  readCsv('sale,status,status_label\n1,open,Active\n2,open,Active\n3,closed,Done\n4,closed,Done')
])('does not normalize without repeated entity-key evidence (%j)', (csv) => {
  const { parents, child } = inferNormalization(csv);
  expect(parents).toEqual([]);
  expect(child.table.fields).toHaveLength(csv.header.length);
});

test('respects minimum groups and excludes attributes above the conflict threshold', () => {
  const csv = readCsv('company_id,company_name,company_city\nC1,Acme,Boston\nC1,Acme,Denver\nC1,Acme,Boston');
  expect(inferNormalization(csv, { minGroupSize: 4 }).parents).toEqual([]);
  expect(inferNormalization(csv).parents[0].extraction.columns).toEqual({ company_id: 'company_id', company_name: 'company_name' });
  expect(() => inferNormalization(csv, { maxConflictRatio: NaN })).toThrow(RangeError);
});

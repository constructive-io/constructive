import { detectDelimiter, parseDelimited, protectFormulaText, readCsv, readDelimitedTable, unprotect, writeCsv, writeDelimited } from '../src';

test.each([',', '\t', ';', '|'] as const)('detects %j outside quoted cells', (delimiter) => {
  const text = `\uFEFFName${delimiter}Note\r\n\r\nAda${delimiter}"a ""quote""\r\nand a line"\r\n`;
  expect(detectDelimiter(text)).toBe(delimiter);
  expect(readCsv(text)).toEqual({
    header: ['Name', 'Note'],
    records: [{ row: 3, fields: ['Ada', 'a "quote"\r\nand a line'] }]
  });
});

test('reads explicit delimiters and preserves empty cells', () => {
  expect(parseDelimited('""\r\n\r\n', ',')).toEqual([{ row: 1, fields: [''] }]);
  expect(readDelimitedTable('Name|\rValue|', '|').records[0].fields).toEqual(['Value', '']);
  expect(readCsv('Name,  \nAda,').header).toEqual(['Name', 'Column 2']);
});

test('reports malformed and empty input without breaking the tolerant reader', () => {
  expect(readDelimitedTable('A,B\n1,"bad').unclosedQuoteRow).toBe(2);
  expect(() => readCsv('A,B\n1,"bad')).toThrow('never closed');
  expect(() => readCsv('A,B\n,\n')).toThrow('no rows');
  expect(readDelimitedTable('')).toEqual({ delimiter: ',', header: [], records: [], unclosedQuoteRow: null });
});

test('protects formula text but not numeric strings and can export raw TSV or CSV', () => {
  const fields = ['=2+2', '@SUM(A1)', '\tvalue', '\rhello', '+formula', '-12.34', ' Ada ', '"'];
  const csv = writeCsv([['Header'], fields]);
  expect(csv.startsWith('\uFEFF')).toBe(true);
  expect(readCsv(csv).records[0].fields).toEqual(["'=2+2", "'@SUM(A1)", "'\tvalue", "'\rhello", "'+formula", '-12.34', ' Ada ', '"']);
  expect(readCsv(csv).records[0].fields.map(unprotect)).toEqual(fields);
  expect(protectFormulaText('-cmd')).toBe("'-cmd");
  expect(unprotect("'name")).toBe("'name");
  expect(writeCsv([['=1']], { bom: false, protectFormulas: false })).toBe('=1\r\n');
  expect(writeDelimited([['a\tb', 'c'], ['d', 'e']], '\t')).toBe('"a\tb"\tc\r\nd\te');
});

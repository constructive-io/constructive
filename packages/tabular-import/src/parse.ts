// Delimited text (CSV, TSV and their semicolon or pipe variants), read and written.
//
// Reading follows RFC 4180 and what spreadsheets write: a field may be quoted, a
// quoted field may hold the delimiter, line breaks and doubled quotes, lines end
// in CRLF, LF or CR, and a leading byte-order mark is dropped. The delimiter is
// detected from the first lines when the caller does not name one.

export type Delimiter = ',' | '\t' | ';' | '|';

export const DELIMITERS: readonly Delimiter[] = ['\t', ',', ';', '|'];

/** One record of a delimited text. */
export interface DelimitedRecord {
  /** The record's row number as a spreadsheet app shows it: the first record is row 1, blank lines count. */
  row: number;
  fields: string[];
}

export interface DelimitedTable {
  delimiter: Delimiter;
  /** The first record. */
  header: string[];
  /** Every record after the header, blank lines left out. */
  records: DelimitedRecord[];
  /** The row of a quoted field that is never closed (it runs to the end of the text), or null. */
  unclosedQuoteRow: number | null;
}

const BOM = '\uFEFF';
/** Characters the delimiter detection reads. */
const DETECTION_SAMPLE = 8192;

function scan(text: string, delimiter: Delimiter): { records: DelimitedRecord[]; unclosedQuoteRow: number | null } {
  const source = text.startsWith(BOM) ? text.slice(1) : text;
  const records: DelimitedRecord[] = [];
  let fields: string[] = [];
  let field = '';
  let inQuotes = false;
  let quotedField = false;
  let row = 0;

  const endRecord = () => {
    fields.push(field);
    row += 1;
    // A blank line is no record, but it keeps its row number.
    if (fields.length > 1 || fields[0] !== '' || quotedField) records.push({ row, fields });
    fields = [];
    field = '';
    quotedField = false;
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (inQuotes) {
      if (character !== '"') field += character;
      else if (source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else inQuotes = false;
      continue;
    }
    if (character === '"' && field === '') {
      inQuotes = true;
      quotedField = true;
    } else if (character === delimiter) {
      fields.push(field);
      field = '';
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      endRecord();
    } else {
      field += character;
    }
  }
  const unclosedQuoteRow = inQuotes ? row + 1 : null;
  if (field !== '' || fields.length > 0 || quotedField) endRecord();
  return { records, unclosedQuoteRow };
}

/** The records of a delimited text, blank lines left out. */
export function parseDelimited(text: string, delimiter: Delimiter): DelimitedRecord[] {
  return scan(text, delimiter).records;
}

/**
 * The delimiter a text uses: the candidate that splits the first lines into the
 * same number of fields (more than one) most often. Tab wins a tie, then comma.
 */
export function detectDelimiter(text: string): Delimiter {
  const sample = text.slice(0, DETECTION_SAMPLE);
  let best: { delimiter: Delimiter; score: number } = { delimiter: ',', score: 0 };
  for (const delimiter of DELIMITERS) {
    const counts = parseDelimited(sample, delimiter).slice(0, 20).map((record) => record.fields.length);
    const frequency = new Map<number, number>();
    for (const count of counts) frequency.set(count, (frequency.get(count) ?? 0) + 1);
    let score = 0;
    for (const [count, times] of frequency) if (count > 1) score = Math.max(score, times * 100 + count);
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

/** Read a delimited text into a header and records. */
export function readDelimitedTable(text: string, delimiter: Delimiter = detectDelimiter(text)): DelimitedTable {
  const { records, unclosedQuoteRow } = scan(text, delimiter);
  const [first, ...rest] = records;
  return { delimiter, header: first?.fields ?? [], records: rest, unclosedQuoteRow };
}

function quoteField(value: string, delimiter: Delimiter): string {
  return value.includes(delimiter) || /["\r\n]/.test(value) || value !== value.trim()
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

/** Write records as delimited text with CRLF line ends, quoting only the fields that need it. */
export function writeDelimited(records: readonly (readonly string[])[], delimiter: Delimiter = ','): string {
  return records.map((record) => record.map((value) => quoteField(value, delimiter)).join(delimiter)).join('\r\n');
}

export type CsvRecord = DelimitedRecord;
export type CsvTable = Pick<DelimitedTable, 'header' | 'records'>;

export function readCsv(text: string): CsvTable {
  const { records, unclosedQuoteRow } = scan(text, detectDelimiter(text));
  if (unclosedQuoteRow !== null) throw new Error('A quoted value in the file is never closed.');
  const [first, ...rest] = records.filter((record) => record.fields.some((value) => value.trim() !== ''));
  if (!first || !rest.length) throw new Error('The file has no rows below the header.');
  return { header: first.fields.map((name, i) => name.trim() || `Column ${i + 1}`), records: rest };
}

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function protectFormulaText(text: string): string {
  return FORMULA_START.test(text) && !NUMERIC_TEXT.test(text) ? `'${text}` : text;
}

export function unprotect(value: string): string {
  const text = value.slice(1);
  return value.startsWith("'") && protectFormulaText(text) !== text ? text : value;
}

export function writeCsv(
  records: readonly (readonly string[])[],
  { protectFormulas = true, bom = true }: { protectFormulas?: boolean; bom?: boolean } = {}
): string {
  const safe = protectFormulas ? records.map((record) => record.map(protectFormulaText)) : records;
  return `${bom ? BOM : ''}${writeDelimited(safe)}\r\n`;
}

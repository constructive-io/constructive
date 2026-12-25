// A table that the import creates from the file: column names and types, guessed
// from all values, and the table as the card and the row checks see it.

import { type CsvTable, unprotect } from './parse';
import type { FieldKind, ImportTable } from './types';
import { detectDateOrder, parseDay, squash } from './values';

export const COLUMN_TYPES = ['text', 'number', 'date', 'yes_no', 'email'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export type NewColumn = { name: string; type: ColumnType; unique?: boolean };

export type NewTable = {
  tableName: string;
  /** The database to create, or null to add the table to an existing database. */
  databaseName: string | null;
  /** One entry per file column; null leaves the column out. */
  columns: (NewColumn | null)[];
};

/** The agent's choice for one file column, by its squashed header. */
export type ColumnProposals = ReadonlyMap<string, { name?: string; type?: ColumnType; unique?: boolean } | null>;

const KINDS: Record<ColumnType, FieldKind> = {
  text: 'text',
  number: 'decimal',
  date: 'date',
  yes_no: 'boolean',
  email: 'email'
};

const NAME_LIMIT = 40;
// Names that every table has, or that SQL or the API keep for themselves.
const RENAMED_COLUMNS: Record<string, string> = {
  id: 'external_id',
  owner: 'owner_name',
  owner_id: 'external_owner_id',
  created_at: 'source_created_at',
  updated_at: 'source_updated_at'
};
const RESERVED_COLUMNS = new Set(
  'entity_id node node_id query user order group select table from where to default desc asc limit offset check primary references unique'.split(
    ' '
  )
);
const RESERVED_TABLES = new Set(
  'users user sessions roles files buckets app_files app_buckets domains sites routes redirects memberships invites permissions limits profiles emails phone_numbers'.split(
    ' '
  )
);

const snake = (raw: string) =>
  raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, NAME_LIMIT)
    .replace(/_+$/, '');

// The database's own naming rule (inflection.no_single_underscores): an
// underscore next to a lone letter goes, so `plan_b` is stored as `planb`.
function withoutLoneLetters(name: string): string {
  let out = name;
  const first = /^([a-z])_/.exec(out)?.[1];
  if (first) out = out.replaceAll(`${first}_`, first);
  const last = /_([a-z])$/.exec(out)?.[1];
  if (last) out = out.replaceAll(`_${last}`, last);
  for (const [, part] of out.matchAll(/_([a-z]_)/g)) out = out.replaceAll(`_${part}`, part);
  return out;
}

/** A name that the database keeps as it is, so the card shows what is created. */
function kept(name: string): string {
  const next = withoutLoneLetters(name);
  return next === name ? name : kept(next);
}

function unused(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n += 1) {
    const suffix = `_${n}`;
    const stem = name.slice(0, NAME_LIMIT - suffix.length).replace(/_+$/, '');
    const candidate = kept(`${stem}${suffix}`);
    if (!taken.has(candidate)) return candidate;
  }
}

export function columnName(raw: string, taken: ReadonlySet<string>, fallback = 'column'): string {
  let name = kept(snake(raw) || fallback);
  if (!/^[a-z]/.test(name)) name = `col_${name}`;
  name = Object.hasOwn(RENAMED_COLUMNS, name) ? RENAMED_COLUMNS[name]
    : RESERVED_COLUMNS.has(name) ? `${name}_value` : name;
  return unused(name, taken);
}

export function tableName(raw: string, taken: ReadonlySet<string> = new Set()): string {
  let name = kept(snake(raw) || 'records');
  if (!/^[a-z]/.test(name)) name = `table_${name}`;
  if (RESERVED_TABLES.has(name)) name = `${name}_list`;
  return unused(name, taken);
}

/** The name a file suggests: `Contacts-100.csv` gives `contacts`. */
export const tableNameOfFile = (fileName: string): string =>
  tableName(fileName.replace(/\.[^.]+$/, '').replace(/[\s_-]*\d+$/, ''));

const WORDS = new Set(['yes', 'no', 'true', 'false', 'y', 'n']);
const NUMBER = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** The type that every value of a column fits; text when unsure. */
export function guessType(values: readonly string[]): ColumnType {
  const filled = values.map((v) => unprotect(v).trim()).filter(Boolean);
  if (!filled.length) return 'text';
  const all = (test: (value: string) => boolean) => filled.every(test);
  if (all((v) => WORDS.has(v.toLowerCase()))) return 'yes_no';
  // A leading zero or a very long number is a code, such as a postcode or an id.
  if (all((v) => NUMBER.test(v) && !/^-?0\d/.test(v) && v.replace(/\D/g, '').length <= 15)) {
    return 'number';
  }
  const { order } = detectDateOrder(filled);
  if (all((v) => parseDay(v, order) !== null)) return 'date';
  return all((v) => EMAIL.test(v)) ? 'email' : 'text';
}

export function proposeColumns(
  csv: CsvTable,
  proposals: ColumnProposals = new Map()
): NewTable['columns'] {
  const taken = new Set<string>();
  return csv.header.map((header, i) => {
    const proposal = proposals.get(squash(header));
    if (proposal === null) return null;
    const name = columnName(proposal?.name || header, taken, `column_${i + 1}`);
    taken.add(name);
    const type = proposal?.type ?? guessType(csv.records.map((r) => r.fields[i] ?? ''));
    return { name, type, ...(proposal?.unique !== undefined ? { unique: proposal.unique } : {}) };
  });
}

/** The typed names as the database takes them. A blank name stays blank. */
export function tidyNewTable(table: NewTable): NewTable {
  const tidy = (name: string, fix: (raw: string) => string) => (name.trim() ? fix(name) : '');
  return {
    ...table,
    tableName: tidy(table.tableName, tableName),
    columns: table.columns.map(
      (c) => c && { ...c, name: tidy(c.name, (name) => columnName(name, new Set())) }
    )
  };
}

const notKept = (name: string, fixed: string) =>
  `“${name}” is not a name the database keeps. Use “${fixed}”.`;

/** Why the card's table cannot be created as it stands, or null. */
export function newTableProblem(table: NewTable, width: number): string | null {
  const columns = table.columns.filter((c): c is NewColumn => c !== null);
  if (table.columns.length !== width) return 'The columns do not fit this file.';
  if (!columns.length) return 'Keep at least one column.';
  if (!table.tableName.trim()) return 'Give the table a name.';
  if (tableName(table.tableName) !== table.tableName) {
    return notKept(table.tableName, tableName(table.tableName));
  }
  const taken = new Set<string>();
  for (const column of columns) {
    if (!COLUMN_TYPES.includes(column.type)) return 'A column has an unknown type.';
    if (!column.name.trim()) return 'Give every column a name.';
    if (taken.has(column.name)) return `Two columns are named “${column.name}”.`;
    const fixed = columnName(column.name, new Set());
    if (fixed !== column.name) return notKept(column.name, fixed);
    taken.add(column.name);
  }
  return null;
}

export const mappingOfNewTable = (table: NewTable) => table.columns.map((c) => c?.name ?? null);

/** The new table as the preview and the row checks see it. Nothing in it is required. */
export function newImportTable(table: NewTable): ImportTable {
  return {
    name: table.tableName,
    label: table.tableName,
    ownerFields: [],
    fields: table.columns
      .filter((c): c is NewColumn => c !== null)
      .map((c) => ({
        name: c.name, label: c.name, kind: KINDS[c.type], required: false,
        ...(c.unique !== undefined ? { unique: c.unique } : {})
      }))
  };
}

import type { CsvTable } from './parse';
import type { PlannedRow } from './plan';
import type { DuplicateMode, FailedRow, ImportChoice, ImportTable, MatchKeySpec } from './types';
import { squash } from './values';

export function findTable(tables: readonly ImportTable[], name: string): ImportTable {
  const wanted = squash(name);
  const table = tables.find((t) => squash(t.name) === wanted || squash(t.label) === wanted);
  if (table) return table;
  const names = tables.map((t) => t.label).join(', ');
  throw new Error(`No table "${name}" takes rows. The tables are: ${names || 'none'}.`);
}

export function checkMapping(csv: CsvTable, table: ImportTable, mapping: ImportChoice['mapping']): void {
  const used = mapping.filter((name): name is string => name !== null);
  const known = new Set(table.fields.map((f) => f.name));
  if (
    mapping.length !== csv.header.length ||
    new Set(used).size !== used.length ||
    used.some((name) => !known.has(name))
  ) {
    throw new Error('The column mapping does not fit this table.');
  }
}

export function checkLinkMatches(table: ImportTable, linkMatches?: ImportChoice['linkMatches']): void {
  for (const [name, match] of Object.entries(linkMatches ?? {})) {
    if (!table.fields.find((field) => field.name === name)?.linkOptions?.some((option) => option.name === match)) {
      throw new Error(`“${match}” is not a link match option for “${name}”.`);
    }
  }
}

export function duplicateProblem(
  { duplicateMode, matchKey }: { duplicateMode?: DuplicateMode; matchKey?: MatchKeySpec },
  table: ImportTable,
  choice: Pick<ImportChoice, 'mapping'>
): string | undefined {
  if (!duplicateMode || duplicateMode === 'fail') return;
  if (!matchKey?.columns.length) {
    return duplicateMode === 'upsert' ? 'Choose match-key columns before running an upsert.' : undefined;
  }
  const { columns, constraint } = matchKey;
  const filled = new Set([...choice.mapping, ...table.ownerFields]);
  if (columns.some((column) => !filled.has(column))) {
    return 'The match key must be filled by the mapping or the signed-in user.';
  }
  if (
    constraint &&
    table.uniqueConstraints &&
    !table.uniqueConstraints.some(
      (candidate) =>
        candidate.name === constraint &&
        candidate.columns.length === columns.length &&
        candidate.columns.every((column) => columns.includes(column))
    )
  ) {
    return 'The named unique constraint does not match the chosen columns.';
  }
}

/** `people` gives `people-2`, and `people-2` gives `people-3`. */
export function numberedName(name: string): string {
  const [, base = name, n] = /^(.*)-(\d+)$/.exec(name) ?? [];
  return `${base}-${n ? Number(n) + 1 : 2}`;
}

export function failedRowsOf(rows: readonly PlannedRow[]): FailedRow[] {
  return rows.filter(({ problems }) => problems.length > 0).map(({ row, cells, problems }) => ({
    row,
    column: problems[0].column,
    reason: problems.map((p, i) => (i && p.column ? `${p.column}: ${p.reason}` : p.reason)).join(' '),
    cells
  }));
}

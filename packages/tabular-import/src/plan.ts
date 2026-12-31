import { isExactMatch, mappingProblems } from './match';
import { type CsvTable, unprotect } from './parse';
import type {
  DateOrder,
  ImportChoice,
  ImportField,
  ImportProblem,
  ImportTable,
  ProposalView
} from './types';
import { detectDateOrder, parseValue } from './values';

/** Per link field name: label of a linked record to the ids that carry it. */
export type LinkIndex = ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;

export type PlannedRow = {
  row: number;
  cells: string[];
  values: Record<string, unknown>;
  problems: (ImportProblem & { columnIndex: number })[];
};

const PREVIEW_ROWS = 8;
const SHOWN_PROBLEMS = 200;

const fieldMap = (table: ImportTable) => new Map(table.fields.map((f) => [f.name, f]));

const linkNoun = (field: ImportField) => field.label.toLowerCase();

function cellValue(field: ImportField, raw: string, order: DateOrder, links: LinkIndex) {
  if (field.kind !== 'link') return parseValue(field, raw, order);
  const ids = links.get(field.name)?.get(raw.trim()) ?? [];
  if (ids.length === 1) return { ok: true as const, value: ids[0] };
  const reason =
    ids.length === 0
      ? `No ${linkNoun(field)} named “${raw.trim()}”.`
      : `More than one ${linkNoun(field)} is named “${raw.trim()}”.`;
  return { ok: false as const, reason };
}

export function planRows(
  csv: CsvTable,
  table: ImportTable,
  choice: ImportChoice,
  links: LinkIndex = new Map()
): PlannedRow[] {
  const fields = fieldMap(table);
  const mapped = choice.mapping.flatMap((name, index) => {
    const field = name ? fields.get(name) : undefined;
    return field ? [{ index, field }] : [];
  });
  return csv.records.map(({ row, fields: cells }) => {
    const values: [string, unknown][] = [];
    const problems: PlannedRow['problems'] = [];
    const problem = (columnIndex: number, value: string, reason: string) =>
      problems.push({ row, column: csv.header[columnIndex] ?? '', columnIndex, value, reason });
    if (cells.slice(csv.header.length).some((cell) => cell.trim() !== '')) {
      problem(-1, '', 'This row has more values than the header has columns.');
    }
    for (const { index, field } of mapped) {
      const raw = unprotect(cells[index] ?? '');
      if (raw.trim() === '') {
        if (field.required && !table.ownerFields.includes(field.name)) problem(index, '', `${field.label} is empty.`);
        continue;
      }
      const parsed = cellValue(field, raw, choice.dateOrder, links);
      if (parsed.ok === false) problem(index, raw, parsed.reason);
      else values.push([field.name, parsed.value]);
    }
    return { row, cells, values: Object.fromEntries(values), problems };
  });
}

export function missingRequired(table: ImportTable, choice: ImportChoice): string[] {
  const mapped = new Set(choice.mapping);
  return table.fields.filter((f) => f.required && !mapped.has(f.name) && !table.ownerFields.includes(f.name))
    .map((f) => f.label);
}

const isDateKind = (field: ImportField | undefined) =>
  field?.kind === 'date' || field?.kind === 'datetime';

export function dateOrderOf(csv: CsvTable, table: ImportTable, choice: Pick<ImportChoice, 'mapping'>) {
  const fields = fieldMap(table);
  const columns = choice.mapping.flatMap((name, i) =>
    name && isDateKind(fields.get(name)) ? [i] : []
  );
  return detectDateOrder(csv.records.flatMap((r) => columns.map((i) => unprotect(r.fields[i] ?? ''))));
}

export function distinctLinkValues(csv: CsvTable, table: ImportTable, choice: ImportChoice): Map<string, string[]> {
  const fields = fieldMap(table);
  const values = new Map<string, Set<string>>();
  choice.mapping.forEach((name, index) => {
    if (!name || fields.get(name)?.kind !== 'link') return;
    const texts = values.get(name) ?? new Set<string>();
    for (const record of csv.records) {
      const text = unprotect(record.fields[index] ?? '').trim();
      if (text) texts.add(text);
    }
    if (texts.size) values.set(name, texts);
  });
  return new Map([...values].map(([field, texts]) => [field, [...texts]]));
}

function linkMatchReason(reason: string, field: ImportField | undefined, match: string | undefined): string {
  if (!field?.link || match === field.link.labelField) return reason;
  const option = field.linkOptions?.find(({ name }) => name === match);
  if (!option) return reason;
  const noun = field.label.toLowerCase();
  const label = option.label.toLowerCase();
  const missing = `No ${noun} named “`;
  if (reason.startsWith(missing)) return `No ${noun} with ${label} “${reason.slice(missing.length)}`;
  const ambiguous = `More than one ${noun} is named “`;
  return reason.startsWith(ambiguous)
    ? `More than one ${noun} has ${label} “${reason.slice(ambiguous.length)}`
    : reason;
}

export function proposalView(input: {
  csv: CsvTable;
  fileName: string;
  table: ImportTable;
  tables: ProposalView['tables'];
  choice: ImportChoice;
  links?: LinkIndex;
}): ProposalView {
  const { csv, fileName, table, tables, choice, links } = input;
  const fields = fieldMap(table);
  const rows = planRows(csv, table, choice, links);
  if (choice.linkMatches) {
    for (const { problems } of rows) {
      for (const problem of problems) {
        const name = choice.mapping[problem.columnIndex];
        if (name && Object.hasOwn(choice.linkMatches, name)) {
          problem.reason = linkMatchReason(problem.reason, fields.get(name), choice.linkMatches[name]);
        }
      }
    }
  }
  const bad = rows.filter((row) => row.problems.length > 0);
  const missing = missingRequired(table, choice);
  const [blocked] = mappingProblems(choice.mapping, table);
  // The preview leads with the problem rows, then fills with the first good ones.
  const shown = [...bad, ...rows.filter((row) => row.problems.length === 0)].slice(0, PREVIEW_ROWS);
  return {
    file: { name: fileName, rows: rows.length },
    table: table.name,
    tables,
    fields: table.fields,
    columns: csv.header.map((header, i) => {
      const name = choice.mapping[i] ?? null;
      const field = name ? fields.get(name) : undefined;
      return {
        header,
        sample: csv.records.find((r) => r.fields[i]?.trim())?.fields[i] ?? '',
        field: field ? name : null,
        suggested: Boolean(field && !isExactMatch(header, field))
      };
    }),
    dateOrder: choice.dateOrder,
    ...(choice.linkMatches ? { linkMatches: choice.linkMatches } : {}),
    dateQuestion: dateOrderOf(csv, table, choice).question,
    problems: bad
      .flatMap((row) => row.problems.map(({ columnIndex: _, ...problem }) => problem))
      .slice(0, SHOWN_PROBLEMS),
    problemRows: bad.length,
    ready: blocked ? 0 : rows.length - bad.length,
    ...(blocked ? { blocked } : {}),
    ...(choice.newTable ? { newTable: choice.newTable } : {}),
    missingRequired: missing,
    ownerNote: table.ownerFields.length > 0,
    preview: shown.map(({ row, cells, problems }) => ({
      row,
      cells: csv.header.map((_, i) => {
        const issue = problems.find((p) => p.columnIndex === i);
        return { text: cells[i] ?? '', ...(issue ? { problem: issue.reason } : {}) };
      })
    }))
  };
}

import { checkMapping, findTable } from './import-choice';
import { matchColumns } from './match';
import {
  type ForeignKeyEdge, type NormalizedImportPlan, planNormalizedImport, type SheetTableMapping
} from './normalize';
import type { CsvTable } from './parse';
import { dateOrderOf, type LinkIndex } from './plan';
import type { DateOrder, ImportChoice, ImportField, ImportTable } from './types';
import { squash } from './values';
import { planWorkbookImport } from './workbook';

export type WorkbookSheet = {
  /** The file's name, or the sheet's title in a stored workbook. */
  name: string;
  csv: CsvTable;
  /** The table that gets the rows. Without it the sheet's name picks one. */
  table?: string;
  proposed?: ReadonlyMap<string, string | null>;
  previewOnly?: string;
};

export type WorkbookPlanRequest = {
  sheets: readonly WorkbookSheet[];
  createMissingParents?: boolean;
  dateOrder?: DateOrder;
};

export type WorkbookPlanOptions = {
  loadLinks: (table: ImportTable, csv: CsvTable, choice: ImportChoice) => Promise<LinkIndex>;
  pickedDateOrder?: DateOrder;
  primaryKeyOf?: (tableName: string) => string | undefined;
};

export type WorkbookPlanResult = {
  plan: NormalizedImportPlan;
  matched: MatchedWorkbookSheet[];
  dateQuestion: string | undefined;
  dateOrder: DateOrder;
  conflict: string | undefined;
};

const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

const singular = (name: string) =>
  squash(name)
    .replace(/ies$/, 'y')
    .replace(/(ss|us|x|ch|sh)es$/, '$1')
    .replace(/([^su])s$/, '$1');

function destinationOf(tables: readonly ImportTable[], sheet: WorkbookSheet): ImportTable {
  if (sheet.table) return findTable(tables, sheet.table);
  const wanted = singular(sheet.name.replace(/\.[^.]+$/, ''));
  const matches = tables.filter((t) => singular(t.name) === wanted || singular(t.label) === wanted);
  if (matches.length === 1) return matches[0];
  const names = tables.map((t) => t.label).join(', ');
  throw new Error(
    `No table is clear for “${sheet.name}”. Pass its table. The tables are: ${names || 'none'}.`
  );
}

export type MatchedWorkbookSheet = {
  name: string;
  source: WorkbookSheet;
  table: ImportTable;
  mapping: (string | null)[];
};

const cellsOf = ({ source, mapping }: MatchedWorkbookSheet, field: string): string[] => {
  const index = mapping.indexOf(field);
  if (index < 0) return [];
  return source.csv.records.map((record) => record.fields[index]?.trim() ?? '').filter(Boolean);
};

function matchSheets(tables: readonly ImportTable[], sources: readonly WorkbookSheet[]) {
  const taken = new Set<string>();
  const matched = sources.map((source): MatchedWorkbookSheet => {
    const table = destinationOf(tables, source);
    let name = table.label;
    for (let n = 2; taken.has(name); n += 1) name = `${table.label} ${n}`;
    taken.add(name);
    const mapping = matchColumns(source.csv.header, table.fields, new Map(source.proposed));
    checkMapping(source.csv, table, mapping);
    return { name, source, table, mapping };
  });

  const inferred = planWorkbookImport(
    matched.map(({ name, source }) => ({ name, csv: source.csv }))
  );
  const position = (table: string, column: string) => {
    const sheet = inferred.mappings.findIndex((mapping) => mapping.targetTable === table);
    return { sheet, index: inferred.tables[sheet].fields.findIndex((f) => f.name === column) };
  };
  /** `child sheet.field` to the parent field that the sheets join on. */
  const joins = new Map<string, string>();
  for (const edge of inferred.foreignKeys) {
    if (edge.compositeColumns) continue;
    const from = position(edge.fromTable, edge.fromColumn);
    const to = position(edge.toTable, edge.toColumn);
    const child = matched[from.sheet];
    const parent = matched[to.sheet];
    if (child.table.name === parent.table.name) continue;
    const header = child.source.csv.header[from.index];
    if (child.source.proposed?.get(squash(header)) === null) continue;
    const links = child.table.fields.filter((f) => f.link?.table === parent.table.name);
    const current = child.mapping[from.index];
    const field = current
      ? links.find((f) => f.name === current)
      : links.length === 1 && !child.mapping.includes(links[0].name)
        ? links[0]
        : undefined;
    if (!field) continue;
    child.mapping[from.index] = field.name;
    const target = parent.mapping[to.index];
    if (target) joins.set(`${child.name}.${field.name}`, target);
  }
  return { matched, joins };
}

type Reference = {
  sheet: string;
  /** Null leaves the sheet's values as they are. */
  edge: ForeignKeyEdge | null;
  /** The parent columns that hold the most of the sheet's values. Empty when none holds any. */
  fits: string[];
  ids: boolean;
};

/**
 * The parent column that a sheet's reference names, when a sheet of the parent
 * table is in the workbook. A null edge leaves the reference to the rows that exist.
 */
function referenceOf(
  primaryKeyOf: (tableName: string) => string | undefined,
  matched: readonly MatchedWorkbookSheet[],
  child: MatchedWorkbookSheet,
  field: ImportField & { link: NonNullable<ImportField['link']> },
  inferred: string | undefined
): Reference {
  const none: Reference = { sheet: child.source.name, edge: null, fits: [], ids: false };
  const { link } = field;
  if (link.table === child.table.name) return none;
  const parents = matched.filter((sheet) => sheet.table.name === link.table);
  if (!parents.length) return none;
  const known = new Set(parents[0].table.fields.map((f) => f.name));
  const edge = (toColumn: string): ForeignKeyEdge => ({
    fromTable: child.table.name,
    fromColumn: field.name,
    toTable: link.table,
    toColumn
  });
  if (link.keyField && link.keyField !== primaryKeyOf(link.table)) {
    return known.has(link.keyField)
      ? { ...none, edge: { ...edge(link.keyField), idColumn: null } }
      : none;
  }
  const values = new Set(cellsOf(child, field.name));
  const candidates = [
    ...new Set([inferred, ...(field.linkOptions?.map((o) => o.name) ?? []), link.labelField])
  ].filter((name): name is string => Boolean(name && known.has(name)));
  let fits: string[] = [];
  let found = 0;
  for (const name of candidates) {
    const held = new Set(parents.flatMap((parent) => cellsOf(parent, name)));
    const overlap = [...values].filter((value) => held.has(value)).length;
    if (overlap > found) [fits, found] = [[name], overlap];
    else if (found && overlap === found) fits.push(name);
  }
  if (fits.length) return { ...none, edge: edge(fits[0]), fits };
  if (values.size && [...values].every((value) => UUID.test(value))) return { ...none, ids: true };
  const fallback = [inferred, link.labelField].find((name) => name && known.has(name));
  return fallback ? { ...none, edge: edge(fallback) } : none;
}

/**
 * One edge for a reference that several sheets make. A plan takes one parent
 * column per reference, so sheets that name parents differently conflict.
 */
function edgeAcross(references: readonly Reference[]): { edge: ForeignKeyEdge | null; conflict?: string } {
  const evident = references.filter((r) => r.fits.length || r.ids);
  if (!evident.length) return { edge: references.find((r) => r.edge)?.edge ?? null };
  const [first] = evident;
  const shared = first.fits.find((name) => evident.every((r) => r.fits.includes(name)));
  if (shared) return { edge: { ...first.edge!, toColumn: shared } };
  if (evident.every((r) => r.ids)) return { edge: null };
  const { fromColumn, toTable } = references.find((r) => r.edge)!.edge!;
  const sheets = evident.map((r) => `“${r.sheet}”`).join(' and ');
  return {
    edge: null,
    conflict: `${sheets} name ${toTable} in “${fromColumn}” by different keys. Use one key, or import them separately.`
  };
}

/**
 * A value that more than one parent holds names no parent: refuses the rows that
 * use it. A unique column cannot end up with two.
 */
function refuseAmbiguous(
  plan: NormalizedImportPlan,
  matched: readonly MatchedWorkbookSheet[],
  existing: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>
) {
  for (const { fromTable, fromColumn, toTable, toColumn } of plan.foreignKeys) {
    const parent = plan.stages.find((stage) => stage.targetTable === toTable);
    const child = plan.stages.find((stage) => stage.targetTable === fromTable);
    // A cycle leaves the plan without stages. The card reports it.
    if (!parent || !child) continue;
    if (
      parent.table.uniqueConstraints?.some(
        ({ columns }) => columns.length === 1 && columns[0] === toColumn
      )
    ) {
      continue;
    }
    const held = new Map<string, number>();
    for (const { values, problems } of parent.rows) {
      const value = String(values[toColumn] ?? '');
      if (value && !problems.length) held.set(value, (held.get(value) ?? 0) + 1);
    }
    for (const row of child.rows) {
      const value = String(row.values[fromColumn] ?? '');
      const stored = existing.get(`${fromTable}.${fromColumn}`)?.get(value)?.length ?? 0;
      if (!value || (held.get(value) ?? 0) + stored < 2) continue;
      const { source, mapping } = matched.find((sheet) => sheet.name === row.sourceSheet)!;
      const columnIndex = mapping.indexOf(fromColumn);
      const column = source.csv.header[columnIndex];
      const reason = `More than one ${parent.table.label} record matches “${value}”.`;
      if (!row.problems.length) {
        plan.summary.readyRows -= 1;
        plan.summary.invalidRows += 1;
      }
      row.problems.push({
        row: row.row,
        column,
        columnIndex,
        value,
        reason
      });
      plan.issues.push({ kind: 'row', sheetName: row.sourceSheet, targetTable: fromTable, row: row.row, column, reason });
      plan.ready = false;
    }
  }
}

export async function planWorkbook(
  tables: readonly ImportTable[],
  request: WorkbookPlanRequest,
  options: WorkbookPlanOptions
): Promise<WorkbookPlanResult> {
  const { loadLinks, pickedDateOrder } = options;
  const primaryKeyOf = options.primaryKeyOf ?? ((name) =>
    tables.find((table) => table.name === name)?.fields.find((field) => field.primaryKey)?.name
  );
  const { matched, joins } = matchSheets(tables, request.sheets);
  const references = new Map<string, Reference[]>();
  for (const sheet of matched) {
    for (const field of sheet.table.fields) {
      if (!field.link || !sheet.mapping.includes(field.name)) continue;
      const id = `${sheet.table.name}.${field.name}`;
      const inferred = joins.get(`${sheet.name}.${field.name}`);
      const reference = referenceOf(primaryKeyOf, matched, sheet, { ...field, link: field.link }, inferred);
      references.set(id, [...(references.get(id) ?? []), reference]);
    }
  }
  const edges = new Map<string, ForeignKeyEdge>();
  let conflict: string | undefined;
  for (const [id, made] of references) {
    const across = edgeAcross(made);
    if (across.edge) edges.set(id, across.edge);
    conflict ??= across.conflict;
  }

  const existingRows = new Map<string, Record<string, unknown>[]>();
  const existing = new Map<string, Map<string, readonly string[]>>();
  const mappings: SheetTableMapping[] = [];
  let dateQuestion: string | undefined;
  let dateOrder: DateOrder = request.dateOrder ?? pickedDateOrder ?? 'mdy';
  for (const { name, source, table, mapping } of matched) {
    const read = dateOrderOf(source.csv, table, { mapping });
    const choice = {
      table: table.name,
      mapping,
      dateOrder: request.dateOrder ?? (read.question ? (pickedDateOrder ?? read.order) : read.order)
    };
    if (read.question && !request.dateOrder) {
      dateQuestion ??= read.question;
      dateOrder = choice.dateOrder;
    }
    const linkMatches = Object.fromEntries(
      [...edges.values()]
        .filter((edge) => edge.fromTable === table.name)
        .map((edge) => [edge.fromColumn, edge.toColumn])
    );
    const links = new Map(await loadLinks(table, source.csv, { ...choice, linkMatches }));
    // A reference to a sheet's table is resolved while writing. What the database
    // already holds is only told to the planner, so it is not reported as missing.
    for (const [field, column] of Object.entries(linkMatches)) {
      const { toTable } = edges.get(`${table.name}.${field}`)!;
      const rows = existingRows.get(toTable) ?? [];
      existingRows.set(toTable, rows);
      const id = `${table.name}.${field}`;
      existing.set(id, new Map([...(existing.get(id) ?? []), ...(links.get(field) ?? [])]));
      for (const [value, ids] of links.get(field) ?? []) {
        if (ids.length === 1) rows.push({ [column]: value });
      }
      links.delete(field);
    }
    mappings.push({ sheetName: name, targetTable: table.name, table, choice, links });
  }

  const sheets = matched.map(({ name, source }) => ({ name, csv: source.csv }));
  const plan = planNormalizedImport({
    sheets,
    mappings,
    foreignKeys: [...edges.values()],
    existingRows
  });
  refuseAmbiguous(plan, matched, existing);
  return { plan, matched, dateQuestion, dateOrder, conflict };
}

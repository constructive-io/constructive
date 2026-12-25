import { mappingProblems } from './match';
import type { CsvTable } from './parse';
import { dateOrderOf, type LinkIndex, type PlannedRow, planRows } from './plan';
import type { DateOrder, ImportChoice, ImportField, ImportTable } from './types';
import { parseValue } from './values';

export type SheetInput = { name: string; csv: CsvTable };

export type ForeignKeyEdge = { fromTable: string; fromColumn: string; toTable: string; toColumn: string };

export type ParentExtractionRule = {
  sourceSheet: string;
  targetTable: string;
  naturalKeyColumns: string[];
  /** Destination column to the exact source header. */
  columns: Record<string, string>;
  conflictPolicy?: 'first' | 'last' | 'error';
  dateOrder?: DateOrder;
};

export type SheetTableMapping = {
  sheetName: string;
  targetTable: string;
  table: ImportTable;
  choice: ImportChoice;
  foreignKeys?: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
  links?: LinkIndex;
};

export type NormalizedImportInput = {
  sheets: readonly SheetInput[];
  mappings: readonly SheetTableMapping[];
  /** Metadata for extraction-only targets and tables already in the database. */
  tables?: readonly ImportTable[];
  extractions?: readonly ParentExtractionRule[];
  foreignKeys?: readonly ForeignKeyEdge[];
  /** Table -> referenced column -> existing values. */
  existingKeys?: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<unknown>>>;
};

export type NormalizedRow = PlannedRow & { sourceSheet: string };

export type TableImportStage = {
  targetTable: string;
  table: ImportTable;
  rows: NormalizedRow[];
};

export type NormalizationIssue = {
  kind: 'cycle' | 'mapping' | 'extraction' | 'extraction_conflict' | 'row' | 'foreign_key';
  reason: string;
  sheetName?: string;
  targetTable?: string;
  row?: number;
  column?: string;
};

export type NormalizedImportPlan = {
  stages: TableImportStage[];
  issues: NormalizationIssue[];
  ready: boolean;
  summary: {
    sheetCount: number;
    tableCount: number;
    rowCount: number;
    readyRows: number;
    invalidRows: number;
    extractedRows: number;
  };
};

export function topologicalSortTables(tableNames: readonly string[], edges: readonly ForeignKeyEdge[]): string[] {
  const names = [...new Set(tableNames)];
  const pending = new Map(names.map((name) => [name, 0]));
  const children = new Map(names.map((name) => [name, new Set<string>()]));
  for (const { fromTable, toTable } of edges) {
    const dependents = children.get(toTable);
    if (!dependents || !pending.has(fromTable) || dependents.has(fromTable)) continue;
    dependents.add(fromTable);
    pending.set(fromTable, pending.get(fromTable)! + 1);
  }
  const order = names.filter((name) => pending.get(name) === 0);
  for (let index = 0; index < order.length; index += 1) {
    for (const child of children.get(order[index])!) {
      const count = pending.get(child)! - 1;
      pending.set(child, count);
      if (count === 0) order.push(child);
    }
  }
  if (order.length !== names.length) {
    const blocked = names.filter((name) => pending.get(name)! > 0);
    throw new Error(`Foreign-key cycle prevents ordering: ${blocked.join(', ')}.`);
  }
  return order;
}

const findField = (table: ImportTable | undefined, name: string) => table?.fields.find((field) => field.name === name);
const present = (value: unknown) => value !== undefined && value !== null && value !== '';

function comparable(value: unknown, field?: ImportField): string {
  if (field?.kind === 'integer' || field?.kind === 'bigint' || field?.kind === 'decimal') {
    const parsed = parseValue(field, String(value), 'mdy');
    if (parsed.ok) {
      const [whole, fraction = ''] = String(parsed.value).replace(/^[+-]/, '').split('.');
      const integral = whole.replace(/^0+/, '') || '0';
      const fractional = fraction.replace(/0+$/, '');
      return `${String(parsed.value).startsWith('-') && (integral !== '0' || fractional) ? '-' : ''}${integral}${fractional ? `.${fractional}` : ''}`;
    }
  }
  if (field?.kind === 'uuid') return String(value).toLowerCase();
  if (field?.kind === 'json' || (typeof value === 'object' && value !== null)) {
    return JSON.stringify(value, (_, item) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
        : item
    );
  }
  return String(value);
}

type RowSource = { indexes: Map<string, number>; header: string[] };

export function planNormalizedImport(input: NormalizedImportInput): NormalizedImportPlan {
  const { sheets, mappings, extractions = [], existingKeys } = input;
  const issues: NormalizationIssue[] = [];
  const summary: NormalizedImportPlan['summary'] = {
    sheetCount: sheets.length, tableCount: 0, rowCount: 0, readyRows: 0, invalidRows: 0, extractedRows: 0
  };
  const targets = [...new Set([...mappings.map((mapping) => mapping.targetTable), ...extractions.map((rule) => rule.targetTable)])];
  const edges = [...input.foreignKeys ?? [], ...mappings.flatMap((mapping) => (mapping.foreignKeys ?? []).map((fk) => ({
    fromTable: mapping.targetTable, fromColumn: fk.column, toTable: fk.referencesTable, toColumn: fk.referencesColumn
  })))];
  summary.tableCount = targets.length;

  let order: string[];
  try {
    order = topologicalSortTables(targets, edges);
  } catch (error) {
    issues.push({ kind: 'cycle', reason: (error as Error).message });
    return { stages: [], issues, summary, ready: false };
  }

  const sourceSheets = new Map<string, CsvTable>();
  for (const sheet of sheets) {
    if (sourceSheets.has(sheet.name)) {
      issues.push({ kind: 'mapping', sheetName: sheet.name, reason: `More than one sheet is named “${sheet.name}”.` });
    } else sourceSheets.set(sheet.name, sheet.csv);
  }
  const tables = new Map((input.tables ?? []).map((table) => [table.name, table]));
  for (const mapping of mappings) tables.set(mapping.targetTable, mapping.table);
  const inferred = new Map<string, Set<string>>();
  for (const rule of extractions) {
    if (tables.has(rule.targetTable)) continue;
    const fields = inferred.get(rule.targetTable) ?? new Set<string>();
    Object.keys(rule.columns).forEach((column) => fields.add(column));
    inferred.set(rule.targetTable, fields);
  }
  for (const [name, columns] of inferred) {
    tables.set(name, {
      name, label: name, ownerFields: [],
      fields: [...columns].map((column) => ({ name: column, label: column, kind: 'text', required: false }))
    });
  }
  const stages = order.map((targetTable): TableImportStage => ({ targetTable, table: tables.get(targetTable)!, rows: [] }));
  const byTarget = new Map(stages.map((stage) => [stage.targetTable, stage]));
  const stageEdges = new Map<string, ForeignKeyEdge[]>();
  const seenEdges = new Set<string>();
  for (const edge of edges) {
    if (!byTarget.has(edge.fromTable)) continue;
    const id = JSON.stringify([edge.fromTable, edge.fromColumn, edge.toTable, edge.toColumn]);
    if (seenEdges.has(id)) continue;
    seenEdges.add(id);
    if (!findField(tables.get(edge.fromTable), edge.fromColumn)
      || (tables.has(edge.toTable) && !findField(tables.get(edge.toTable), edge.toColumn))) {
      issues.push({ kind: 'mapping', targetTable: edge.fromTable, column: edge.fromColumn, reason: 'A foreign key names an unknown field.' });
      continue;
    }
    const outgoing = stageEdges.get(edge.fromTable) ?? [];
    outgoing.push(edge);
    stageEdges.set(edge.fromTable, outgoing);
  }

  const rowSources = new Map<NormalizedRow, RowSource>();
  function readRows(sheetName: string, csv: CsvTable, table: ImportTable, choice: ImportChoice, links?: LinkIndex) {
    const indexes = new Map<string, number>();
    choice.mapping.forEach((column, index) => {
      if (column !== null) indexes.set(column, index);
    });
    const outgoing = stageEdges.get(table.name) ?? [];
    const fields = table.fields.map((field): ImportField => {
      if (field.kind !== 'link' || links?.has(field.name)) return field;
      const edge = outgoing.find((edge) => edge.fromColumn === field.name);
      if (!edge) return field;
      const parent = findField(tables.get(edge.toTable), edge.toColumn);
      return { ...field, kind: parent && parent.kind !== 'link' ? parent.kind : 'text', options: parent?.options };
    });
    return planRows(csv, { ...table, fields }, choice, links).map((row): NormalizedRow => {
      const normalized = { ...row, sourceSheet: sheetName };
      rowSources.set(normalized, { indexes, header: csv.header });
      return normalized;
    });
  }

  for (const { sheetName, targetTable, table, choice, links } of mappings) {
    const csv = sourceSheets.get(sheetName);
    const problems = !csv ? [`Sheet “${sheetName}” was not found.`]
      : table.name !== targetTable || choice.table !== targetTable ? ['The mapping does not match its target table.']
        : choice.mapping.length !== csv.header.length ? ['The mapping does not fit the sheet columns.']
          : mappingProblems(choice.mapping, table);
    if (problems.length) {
      problems.forEach((reason) => issues.push({ kind: 'mapping', targetTable, sheetName, reason }));
      continue;
    }
    byTarget.get(targetTable)!.rows.push(...readRows(sheetName, csv!, table, choice, links));
  }

  const extracted = new Map<string, { columns: string[]; rows: Map<string, NormalizedRow> }>();
  for (const rule of extractions) {
    const { sourceSheet: sheetName, targetTable, columns, conflictPolicy = 'error' } = rule;
    const context = { sheetName, targetTable };
    const csv = sourceSheets.get(sheetName);
    const table = tables.get(targetTable)!;
    if (!csv) {
      issues.push({ kind: 'extraction', ...context, reason: `Sheet “${sheetName}” was not found.` });
      continue;
    }

    const naturalKeys = [...new Set(rule.naturalKeyColumns)].sort();
    const fields = Object.keys(columns);
    if (!naturalKeys.length || naturalKeys.length !== rule.naturalKeyColumns.length
      || naturalKeys.some((column) => !Object.hasOwn(columns, column))) {
      issues.push({ kind: 'extraction', ...context, reason: 'Choose distinct natural-key columns supplied by the extraction.' });
      continue;
    }
    const group = extracted.get(targetTable) ?? { columns: naturalKeys, rows: new Map<string, NormalizedRow>() };
    if (JSON.stringify(group.columns) !== JSON.stringify(naturalKeys)) {
      issues.push({ kind: 'extraction', ...context, reason: 'Extractions into the same table must use the same natural key.' });
      continue;
    }
    const positions = fields.map((column) => csv.header.indexOf(columns[column]));
    const absent = fields.filter((column, index) => positions[index] < 0 || positions[index] !== csv.header.lastIndexOf(columns[column]));
    if (absent.length) {
      for (const column of absent) {
        issues.push({ kind: 'extraction', ...context, column, reason: `Header “${columns[column]}” must appear exactly once.` });
      }
      continue;
    }
    const problems = mappingProblems(fields, table);
    if (problems.length) {
      problems.forEach((reason) => issues.push({ kind: 'extraction', ...context, reason }));
      continue;
    }
    extracted.set(targetTable, group);

    const projected = {
      header: fields.map((column) => columns[column]),
      records: csv.records.map(({ row, fields }) => ({ row, fields: positions.map((index) => fields[index] ?? '') }))
    };
    const choice: ImportChoice = {
      table: targetTable, mapping: fields,
      dateOrder: rule.dateOrder ?? mappings.find((mapping) => mapping.sheetName === sheetName)?.choice.dateOrder
        ?? dateOrderOf(projected, table, { mapping: fields }).order
    };
    const rows = readRows(sheetName, projected, table, choice);

    for (const row of rows) {
      if (row.problems.length) {
        for (const problem of row.problems) {
          issues.push({ kind: 'row', ...context, row: row.row, column: problem.column, reason: problem.reason });
        }
        continue;
      }
      const missing = naturalKeys.find((column) => !Object.hasOwn(row.values, column) || !present(row.values[column]));
      if (missing !== undefined) {
        issues.push({ kind: 'extraction', ...context, row: row.row, column: missing, reason: 'A natural-key value is missing.' });
        continue;
      }
      const key = JSON.stringify(naturalKeys.map((column) => comparable(row.values[column], findField(table, column))));
      const existing = group.rows.get(key);
      if (!existing) {
        group.rows.set(key, row);
        continue;
      }
      const names = new Set([...Object.keys(existing.values), ...Object.keys(row.values)]);
      const different = [...names].some((column) =>
        Object.hasOwn(existing.values, column) !== Object.hasOwn(row.values, column)
        || comparable(existing.values[column], findField(table, column)) !== comparable(row.values[column], findField(table, column))
      );
      if (!different) continue;
      if (conflictPolicy === 'last') group.rows.set(key, row);
      else if (conflictPolicy === 'error') {
        issues.push({
          kind: 'extraction_conflict', ...context, row: row.row,
          reason: `Natural key ${key} has different values in sheet “${existing.sourceSheet}”, row ${existing.row}.`
        });
      }
    }
  }

  for (const [target, group] of extracted) {
    byTarget.get(target)!.rows.push(...group.rows.values());
    summary.extractedRows += group.rows.size;
  }
  const keyIndexes = new Map<string, Set<string>>();
  function keysFor(target: string, column: string) {
    const id = JSON.stringify([target, column]);
    const cached = keyIndexes.get(id);
    if (cached) return cached;
    const field = findField(tables.get(target), column);
    const keys = new Set<string>();
    for (const value of existingKeys?.get(target)?.get(column) ?? []) {
      if (present(value)) keys.add(comparable(value, field));
    }
    for (const row of byTarget.get(target)?.rows ?? []) {
      if (!row.problems.length && Object.hasOwn(row.values, column) && present(row.values[column])) {
        keys.add(comparable(row.values[column], field));
      }
    }
    keyIndexes.set(id, keys);
    return keys;
  }

  for (const stage of stages) {
    for (const row of stage.rows) {
      summary.rowCount += 1;
      for (const problem of row.problems) {
        issues.push({
          kind: 'row', sheetName: row.sourceSheet, targetTable: stage.targetTable, row: row.row,
          column: problem.column, reason: problem.reason
        });
      }
      for (const { fromColumn, toTable, toColumn } of stageEdges.get(stage.targetTable) ?? []) {
        if (!Object.hasOwn(row.values, fromColumn)) continue;
        const value = row.values[fromColumn];
        const field = findField(tables.get(toTable), toColumn);
        if (!present(value) || keysFor(toTable, toColumn).has(comparable(value, field))) continue;
        const reason = `No matching ${toTable}.${toColumn} for “${String(value)}”.`;
        const source = rowSources.get(row)!;
        const columnIndex = source.indexes.get(fromColumn) ?? -1;
        row.problems.push({ row: row.row, column: source.header[columnIndex] ?? fromColumn, columnIndex, value: String(value), reason });
        issues.push({
          kind: 'foreign_key', sheetName: row.sourceSheet, targetTable: stage.targetTable, row: row.row,
          column: fromColumn, reason
        });
      }
      if (row.problems.length) summary.invalidRows += 1;
      else summary.readyRows += 1;
    }
  }
  return { stages, issues, summary, ready: issues.length === 0 && summary.readyRows > 0 };
}

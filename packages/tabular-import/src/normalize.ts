import { comparable, present } from './key-values';
import { mappingProblems } from './match';
import type { CsvTable } from './parse';
import { dateOrderOf, type LinkIndex, type PlannedRow, planRows } from './plan';
import type { DateOrder, ImportChoice, ImportField, ImportTable } from './types';

export type SheetInput = { name: string; csv: CsvTable };

export type ForeignKeyColumns = { fromColumn: string; toColumn: string };

export type ForeignKeyEdge = ForeignKeyColumns & {
  fromTable: string;
  toTable: string;
  /** For a composite key, all columns in order, including the first pair above. */
  compositeColumns?: readonly ForeignKeyColumns[];
  /**
   * The column that receives the parent's primary key on execution, or null to
   * keep the sheet values. A single-column key defaults to `fromColumn`. A named
   * column does not need a sheet column.
   */
  idColumn?: string | null;
};

const columnsOf = (edge: ForeignKeyEdge): readonly ForeignKeyColumns[] =>
  edge.compositeColumns?.length ? edge.compositeColumns : [edge];

export type ParentExtractionRule = {
  sourceSheet: string;
  targetTable: string;
  naturalKeyColumns: string[];
  /** Destination column to the exact source header. */
  columns: Record<string, string>;
  conflictPolicy?: 'first' | 'last' | 'error';
  /** Fill missing parent attributes across repeats without treating blanks as conflicts. */
  mergePartialValues?: boolean;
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
  /** Table -> existing rows containing referenced key tuples. */
  existingRows?: ReadonlyMap<string, readonly Readonly<Record<string, unknown>>[]>;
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
  foreignKeys: ForeignKeyEdge[];
  issues: NormalizationIssue[];
  /** Extracted rows that are in no stage, with the values that could be read. */
  rejectedRows: Array<{ targetTable: string; values: Record<string, unknown> }>;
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
type RowSource = { indexes: Map<string, number>; header: string[] };

export function planNormalizedImport(input: NormalizedImportInput): NormalizedImportPlan {
  const { sheets, mappings, extractions = [], existingKeys, existingRows } = input;
  const issues: NormalizationIssue[] = [];
  const rejectedRows: NormalizedImportPlan['rejectedRows'] = [];
  const summary: NormalizedImportPlan['summary'] = {
    sheetCount: sheets.length, tableCount: 0, rowCount: 0, readyRows: 0, invalidRows: 0, extractedRows: 0
  };
  const targets = [...new Set([...mappings.map((mapping) => mapping.targetTable), ...extractions.map((rule) => rule.targetTable)])];
  const edges: ForeignKeyEdge[] = [...input.foreignKeys ?? [], ...mappings.flatMap((mapping) => (mapping.foreignKeys ?? []).map((fk) => ({
    fromTable: mapping.targetTable, fromColumn: fk.column, toTable: fk.referencesTable, toColumn: fk.referencesColumn
  })))];
  summary.tableCount = targets.length;

  let order: string[];
  try {
    order = topologicalSortTables(targets, edges);
  } catch (error) {
    issues.push({ kind: 'cycle', reason: (error as Error).message });
    return { stages: [], foreignKeys: edges, issues, rejectedRows, summary, ready: false };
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
    const pairs = columnsOf(edge);
    const id = JSON.stringify([edge.fromTable, edge.toTable, pairs.map(({ fromColumn, toColumn }) => [fromColumn, toColumn])]);
    if (seenEdges.has(id)) continue;
    seenEdges.add(id);
    if (pairs.some(({ fromColumn, toColumn }) => !findField(tables.get(edge.fromTable), fromColumn)
      || (tables.has(edge.toTable) && !findField(tables.get(edge.toTable), toColumn)))
      || (edge.idColumn && !findField(tables.get(edge.fromTable), edge.idColumn))) {
      issues.push({ kind: 'mapping', targetTable: edge.fromTable, column: edge.fromColumn, reason: 'A foreign key names an unknown field.' });
      continue;
    }
    const outgoing = stageEdges.get(edge.fromTable) ?? [];
    outgoing.push(edge);
    stageEdges.set(edge.fromTable, outgoing);
  }

  /** The table as the sheets must fill it: execution fills the `idColumn` of each reference. */
  function sheetTable(table: ImportTable): ImportTable {
    const filled = new Set((stageEdges.get(table.name) ?? []).map((edge) => edge.idColumn));
    return { ...table, fields: table.fields.map((field) => filled.has(field.name) ? { ...field, required: false } : field) };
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
      const reference = outgoing.flatMap((edge) => columnsOf(edge).map((pair) => ({ ...pair, table: edge.toTable })))
        .find(({ fromColumn }) => fromColumn === field.name);
      if (!reference) return field;
      const parent = findField(tables.get(reference.table), reference.toColumn);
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
          : csv.header.length === 0 && csv.records.length === 0 && table.fields.length === 0 ? []
            : mappingProblems(choice.mapping, sheetTable(table));
    if (problems.length) {
      problems.forEach((reason) => issues.push({ kind: 'mapping', targetTable, sheetName, reason }));
      continue;
    }
    byTarget.get(targetTable)!.rows.push(...readRows(sheetName, csv!, sheetTable(table), choice, links));
  }

  const extracted = new Map<string, { columns: string[]; rows: Map<string, NormalizedRow>; validateRequired: boolean }>();
  for (const rule of extractions) {
    const { sourceSheet: sheetName, targetTable, columns, conflictPolicy = 'error', mergePartialValues } = rule;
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
    const group = extracted.get(targetTable) ?? { columns: naturalKeys, rows: new Map<string, NormalizedRow>(), validateRequired: false };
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
    const targetTableForSheet = sheetTable(table);
    const problems = mappingProblems(fields, targetTableForSheet);
    if (problems.length) {
      problems.forEach((reason) => issues.push({ kind: 'extraction', ...context, reason }));
      continue;
    }
    if (mergePartialValues) group.validateRequired = true;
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
    const naturalKeySet = new Set(naturalKeys);
    const extractionTable = mergePartialValues
      ? {
          ...targetTableForSheet,
          fields: targetTableForSheet.fields.map((field) =>
            naturalKeySet.has(field.name) ? field : { ...field, required: false }
          )
        }
      : targetTableForSheet;
    const rows = readRows(sheetName, projected, extractionTable, choice);

    for (const row of rows) {
      if (row.problems.length) {
        for (const problem of row.problems) {
          issues.push({ kind: 'row', ...context, row: row.row, column: problem.column, reason: problem.reason });
        }
        rejectedRows.push({ targetTable, values: row.values });
        continue;
      }
      const missing = naturalKeys.find((column) => !Object.hasOwn(row.values, column) || !present(row.values[column]));
      if (missing !== undefined) {
        issues.push({ kind: 'extraction', ...context, row: row.row, column: missing, reason: 'A natural-key value is missing.' });
        rejectedRows.push({ targetTable, values: row.values });
        continue;
      }
      const key = JSON.stringify(naturalKeys.map((column) => comparable(row.values[column], findField(table, column))));
      const existing = group.rows.get(key);
      if (!existing) {
        group.rows.set(key, row);
        continue;
      }
      const names = new Set([...Object.keys(existing.values), ...Object.keys(row.values)]);
      const different = [...names].some((column) => {
        const before = Object.hasOwn(existing.values, column);
        const after = Object.hasOwn(row.values, column);
        if (mergePartialValues && (!before || !after)) return false;
        return before !== after
          || comparable(existing.values[column], findField(table, column)) !== comparable(row.values[column], findField(table, column));
      });
      if (mergePartialValues && !(different && conflictPolicy === 'error')) {
        const last = conflictPolicy === 'last';
        const source = last ? row : existing;
        const merged = { ...source, values: last ? { ...existing.values, ...row.values } : { ...row.values, ...existing.values } };
        rowSources.set(merged, rowSources.get(source)!);
        group.rows.set(key, merged);
        continue;
      }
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
    const stageRows = byTarget.get(target)!.rows;
    const table = tables.get(target)!;
    const requiredFields = group.validateRequired
      ? sheetTable(table).fields.filter((field) => field.required && !table.ownerFields.includes(field.name))
      : [];
    for (const row of group.rows.values()) {
      const missing = requiredFields.filter((field) => !Object.hasOwn(row.values, field.name) || !present(row.values[field.name]));
      if (missing.length) {
        const source = rowSources.get(row)!;
        for (const field of missing) {
          const columnIndex = source.indexes.get(field.name) ?? -1;
          issues.push({
            kind: 'row',
            sheetName: row.sourceSheet,
            targetTable: target,
            row: row.row,
            column: source.header[columnIndex] ?? field.name,
            reason: `${field.label} is empty.`
          });
        }
        rejectedRows.push({ targetTable: target, values: row.values });
        continue;
      }
      stageRows.push(row);
      summary.extractedRows += 1;
    }
  }
  const keyIndexes = new Map<string, Set<string>>();
  function keysFor(target: string, columns: string[]) {
    const id = JSON.stringify([target, columns]);
    const cached = keyIndexes.get(id);
    if (cached) return cached;
    const fields = columns.map((column) => findField(tables.get(target), column));
    const keys = new Set<string>();
    const add = (values: readonly unknown[]) => {
      if (values.every(present)) keys.add(JSON.stringify(values.map((value, index) => comparable(value, fields[index]))));
    };
    const project = (row: Readonly<Record<string, unknown>>) => columns.map((column) => Object.hasOwn(row, column) ? row[column] : undefined);
    if (columns.length === 1) {
      for (const value of existingKeys?.get(target)?.get(columns[0]) ?? []) add([value]);
    }
    for (const row of existingRows?.get(target) ?? []) add(project(row));
    for (const row of byTarget.get(target)?.rows ?? []) {
      if (!row.problems.length) add(project(row.values));
    }
    keyIndexes.set(id, keys);
    return keys;
  }

  /** Why execution could not fill an `idColumn` of the row, per column of the sheet's reference. */
  function unfilledReferences(table: ImportTable, row: NormalizedRow) {
    const filled = new Set<string>();
    const blank: Array<{ fromColumn: string; idColumn: string; partial: boolean }> = [];
    for (const edge of stageEdges.get(table.name) ?? []) {
      const { idColumn } = edge;
      if (!idColumn) continue;
      const cells = columnsOf(edge).map(({ fromColumn }) => row.values[fromColumn]);
      if (cells.every(present)) filled.add(idColumn);
      else blank.push({ fromColumn: edge.fromColumn, idColumn, partial: cells.some(present) });
    }
    return blank.flatMap(({ fromColumn, idColumn, partial }) => {
      if (partial) return [{ fromColumn, reason: 'A value of this reference is missing.' }];
      const field = findField(table, idColumn)!;
      if (!field.required || table.ownerFields.includes(idColumn) || filled.has(idColumn) || present(row.values[idColumn])) return [];
      filled.add(idColumn);
      return [{ fromColumn, reason: `${field.label} is required.` }];
    });
  }

  for (const stage of stages) {
    for (const row of stage.rows) {
      summary.rowCount += 1;
      // A row with a refused cell already says why its reference is blank.
      if (!row.problems.length) {
        const source = rowSources.get(row)!;
        for (const { fromColumn, reason } of unfilledReferences(stage.table, row)) {
          const columnIndex = source.indexes.get(fromColumn) ?? -1;
          row.problems.push({ row: row.row, column: source.header[columnIndex] ?? fromColumn, columnIndex, value: '', reason });
        }
      }
      for (const problem of row.problems) {
        issues.push({
          kind: 'row', sheetName: row.sourceSheet, targetTable: stage.targetTable, row: row.row,
          column: problem.column, reason: problem.reason
        });
      }
      for (const edge of stageEdges.get(stage.targetTable) ?? []) {
        const { fromColumn, toTable } = edge;
        const pairs = columnsOf(edge);
        const values = pairs.map(({ fromColumn }) => Object.hasOwn(row.values, fromColumn) ? row.values[fromColumn] : undefined);
        if (!values.every(present)) continue;
        const columns = pairs.map(({ toColumn }) => toColumn);
        const key = JSON.stringify(values.map((value, index) => comparable(value, findField(tables.get(toTable), columns[index]))));
        if (keysFor(toTable, columns).has(key)) continue;
        const value = values.join(', ');
        const target = columns.length === 1 ? `${toTable}.${columns[0]}` : `${toTable} (${columns.join(', ')})`;
        const reason = `No matching ${target} for “${value}”.`;
        const source = rowSources.get(row)!;
        const columnIndex = source.indexes.get(fromColumn) ?? -1;
        row.problems.push({ row: row.row, column: source.header[columnIndex] ?? fromColumn, columnIndex, value, reason });
        issues.push({
          kind: 'foreign_key', sheetName: row.sourceSheet, targetTable: stage.targetTable, row: row.row,
          column: fromColumn, reason
        });
      }
      if (row.problems.length) summary.invalidRows += 1;
      else summary.readyRows += 1;
    }
  }
  return {
    stages, foreignKeys: [...stageEdges.values()].flat(), issues, rejectedRows, summary, ready: issues.length === 0 && summary.readyRows > 0
  };
}

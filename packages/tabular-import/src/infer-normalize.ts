import { comparable, present } from './key-values';
import { mappingOfNewTable, newImportTable, type NewTable, proposeColumns, tableName } from './new-table';
import {
  type ForeignKeyEdge, type NormalizedImportInput, type ParentExtractionRule, planNormalizedImport,
  type SheetTableMapping
} from './normalize';
import type { CsvTable } from './parse';
import { dateOrderOf, planRows } from './plan';
import type { ImportTable } from './types';

export type NormalizationInferenceOptions = {
  sheetName?: string;
  tableName?: string;
  /** Minimum number of rows sharing a complete parent key (default 2). */
  minGroupSize?: number;
  /** Maximum dissenting fraction of observed attribute values in repeated groups (default 0.1). */
  maxConflictRatio?: number;
  conflictPolicy?: ParentExtractionRule['conflictPolicy'];
};

export type InferredParent = {
  table: ImportTable;
  extraction: ParentExtractionRule;
  foreignKey: ForeignKeyEdge;
  /** Rows to review; a conflicting group lists all observed rows, not just the outlier. */
  dirtyCells: Array<{ row: number; column: string; kind: 'missing_key' | 'missing_attribute' | 'conflict' }>;
};

export type NormalizationInference = {
  child: SheetTableMapping;
  parents: InferredParent[];
  input: NormalizedImportInput;
};

const KEY_WORDS = new Set(['id', 'code', 'key', 'number', 'ref', 'sku', 'email']);
const QUALIFIERS = new Set(['region', 'country', 'tenant', 'namespace', 'site', 'type']);
const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function inferNormalization(csv: CsvTable, options: NormalizationInferenceOptions = {}): NormalizationInference {
  const { sheetName = 'records', minGroupSize = 2, maxConflictRatio = 0.1, conflictPolicy = 'error' } = options;
  if (!Number.isInteger(minGroupSize) || minGroupSize < 2 || !(maxConflictRatio >= 0 && maxConflictRatio < 0.5)) {
    throw new RangeError('Use minGroupSize ≥ 2 and maxConflictRatio in [0, 0.5).');
  }
  const name = tableName(options.tableName ?? sheetName);
  const proposed: NewTable = { tableName: name, databaseName: null, columns: proposeColumns(csv) };
  const sourceTable = newImportTable(proposed);
  const mapping = mappingOfNewTable(proposed);
  const choice = { table: name, mapping, dateOrder: dateOrderOf(csv, sourceTable, { mapping }).order };
  const tokens = csv.header.map(words);
  const headers = new Map<string, number>();
  csv.header.forEach((header) => headers.set(header, (headers.get(header) ?? 0) + 1));
  const usable = csv.header.flatMap((header, index) => headers.get(header) === 1 && tokens[index].length ? [index] : []);
  const rows = planRows(csv, sourceTable, choice).map(({ row, values }) => ({
    row, cells: sourceTable.fields.map((field) => present(values[field.name]) ? comparable(values[field.name], field) : undefined)
  }));
  const taken = new Set([name]);
  const claimed = new Set<number>();
  const parents: InferredParent[] = [];

  function evaluate(keys: number[], columns: number[], prefixed: boolean) {
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      const tuple = keys.map((key) => row.cells[key]);
      if (!tuple.every(present)) continue;
      const id = JSON.stringify(tuple);
      const group = groups.get(id) ?? [];
      group.push(row);
      groups.set(id, group);
    }
    const repeated = [...groups.values()].filter((group) => group.length >= minGroupSize);
    if (!repeated.length || (!prefixed && repeated.length < 2)) return;
    const attributes = columns.filter((column) => !keys.includes(column)).flatMap((column) => {
      let observed = 0;
      let conflicts = 0;
      let agreements = false;
      const dirtyCells: InferredParent['dirtyCells'] = [];
      for (const group of groups.values()) {
        const counts = new Map<string, number>();
        for (const row of group) {
          const value = row.cells[column];
          if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
        }
        if (group.length >= minGroupSize) {
          const size = [...counts.values()].reduce((total, count) => total + count, 0);
          const majority = Math.max(0, ...counts.values());
          observed += size;
          conflicts += size - majority;
          agreements ||= majority >= 2;
        }
        for (const row of group) {
          if (row.cells[column] === undefined || counts.size > 1) {
            dirtyCells.push({
              row: row.row, column: csv.header[column],
              kind: row.cells[column] === undefined ? 'missing_attribute' : 'conflict'
            });
          }
        }
      }
      const varies = new Set(rows.map((row) => row.cells[column]).filter(present)).size > 1;
      return agreements && conflicts / observed <= maxConflictRatio && (prefixed || varies)
        ? [{ column, conflicts, dirtyCells }] : [];
    });
    if (!attributes.length) return;
    return { keys, attributes, conflicts: attributes.reduce((total, attr) => total + attr.conflicts, 0) };
  }

  function addParent(entity: string, columns: number[], keys: number[], qualifiers: number[], prefixed: boolean) {
    const available = (column: number) => !claimed.has(column);
    const candidates = keys.filter(available).map((column) => [column]);
    if (prefixed) {
      const strongKeys = keys.filter((column) => KEY_WORDS.has(tokens[column].at(-1)!));
      const repeatable = new Set([...strongKeys, ...qualifiers].filter(available).filter((column) => {
        const values = rows.map((row) => row.cells[column]).filter(present);
        return new Set(values).size < values.length;
      }));
      for (const key of strongKeys.filter((candidate) => repeatable.has(candidate))) {
        for (const qualifier of repeatable) {
          if (key !== qualifier && (!strongKeys.includes(qualifier) || qualifier > key)) {
            candidates.push([key, qualifier]);
          }
        }
      }
    }
    const best = candidates.flatMap((candidate) => {
      const result = evaluate(candidate, columns.filter(available), prefixed);
      return result ? [result] : [];
    }).sort((a, b) => {
      const weak = (key: number) => Number(tokens[key].at(-1) === 'name');
      return weak(a.keys[0]) - weak(b.keys[0]) || b.attributes.length - a.attributes.length
        || a.keys.length - b.keys.length || a.conflicts - b.conflicts;
    })[0];
    if (!best) return;
    const indexes = [...best.keys, ...best.attributes.map(({ column }) => column)];
    const parentName = tableName(entity, taken);
    taken.add(parentName);
    indexes.forEach((index) => claimed.add(index));
    const naturalKeyColumns = best.keys.map((index) => sourceTable.fields[index].name);
    const table: ImportTable = {
      name: parentName, label: entity, ownerFields: [],
      fields: indexes.map((index) => {
        const field = sourceTable.fields[index];
        const key = best.keys.includes(index);
        return { ...field, required: key, ...(key && best.keys.length === 1 ? { unique: true } : {}) };
      }),
      uniqueConstraints: [{ name: `${parentName}_natural_key`, columns: naturalKeyColumns }]
    };
    const extraction: ParentExtractionRule = {
      sourceSheet: sheetName, targetTable: parentName, naturalKeyColumns, conflictPolicy, mergePartialValues: true,
      columns: Object.fromEntries(indexes.map((index) => [sourceTable.fields[index].name, csv.header[index]]))
    };
    const pairs = naturalKeyColumns.map((column) => ({ fromColumn: column, toColumn: column }));
    const foreignKey: ForeignKeyEdge = {
      fromTable: name, toTable: parentName, ...pairs[0], ...(pairs.length > 1 ? { compositeColumns: pairs } : {})
    };
    const dirtyCells = best.attributes.flatMap((attribute) => attribute.dirtyCells);
    for (const row of rows) {
      for (const key of best.keys) {
        if (row.cells[key] === undefined) dirtyCells.push({ row: row.row, column: csv.header[key], kind: 'missing_key' });
      }
    }
    parents.push({ table, extraction, foreignKey, dirtyCells });
  }

  if (rows.length >= minGroupSize) {
    const prefixes = new Map<string, number[]>();
    for (const index of usable) {
      const last = tokens[index].at(-1)!;
      if (tokens[index].length < 2 || (!KEY_WORDS.has(last) && last !== 'name')) continue;
      const prefix = tokens[index].slice(0, -1).join('_');
      const indexes = prefixes.get(prefix) ?? [];
      indexes.push(index);
      prefixes.set(prefix, indexes);
    }
    for (const [prefix, keys] of [...prefixes].sort(([a], [b]) => b.length - a.length)) {
      const columns = usable.filter((column) => tokens[column].join('_').startsWith(`${prefix}_`));
      const qualifiers = columns.filter((column) => tokens[column].slice(0, -1).join('_') === prefix
        && QUALIFIERS.has(tokens[column].at(-1)!));
      addParent(prefix, columns, keys, qualifiers, true);
    }
    const unprefixed = usable.filter((column) => tokens[column].length === 1);
    for (const key of unprefixed.filter((column) => KEY_WORDS.has(tokens[column][0]))) {
      const attributes = unprefixed.filter((column) => !KEY_WORDS.has(tokens[column][0]));
      addParent(`${name}_${tokens[key][0]}`, attributes, [key], [], false);
    }
  }

  const removed = new Set(parents.flatMap(({ extraction }) =>
    Object.keys(extraction.columns).filter((column) => !extraction.naturalKeyColumns.includes(column))));
  const table = { ...sourceTable, fields: sourceTable.fields.filter((field) => !removed.has(field.name)) };
  const child: SheetTableMapping = {
    sheetName, targetTable: name, table,
    choice: { ...choice, mapping: mapping.map((column) => column !== null && removed.has(column) ? null : column) }
  };
  const input: NormalizedImportInput = {
    sheets: [{ name: sheetName, csv }], mappings: [child], tables: parents.map((parent) => parent.table),
    extractions: parents.map((parent) => parent.extraction), foreignKeys: parents.map((parent) => parent.foreignKey)
  };
  return { child, parents, input };
}

export const planInferredNormalization = (csv: CsvTable, options?: NormalizationInferenceOptions) =>
  planNormalizedImport(inferNormalization(csv, options).input);

import { comparable, present } from './key-values';
import { columnName, newImportTable, proposeColumns, tableName } from './new-table';
import {
  type ForeignKeyEdge, type NormalizedImportPlan, planNormalizedImport, type SheetInput, type SheetTableMapping
} from './normalize';
import { protectFormulaText } from './parse';
import { dateOrderOf, planRows } from './plan';
import type { FieldKind, ImportTable } from './types';
import { squash } from './values';

type ProfileCell = string | number | boolean | null;
type SchemaKind = 'string' | 'integer' | 'number' | 'boolean' | 'date' | 'datetime' | 'time' | 'any';
type FieldProfile = { missing: number; distinct: number; min?: number | string; max?: number | string; top?: ProfileCell[] };
type ResourceProfile = {
  row_count: number;
  row_count_exact?: boolean;
  sampled_rows?: number;
  truncated_fields?: number;
  preview?: ProfileCell[][];
  fields: Record<string, FieldProfile>;
};

export type TableSchemaResource = {
  name: string;
  title: string;
  path?: string;
  format?: string;
  mediatype?: string;
  dialect?: Record<string, string | number | boolean>;
  type: 'table';
  schema: {
    fields: Array<{ name: string; type: SchemaKind; title?: string; constraints?: { required?: boolean; unique?: boolean } }>;
    missingValues?: string[];
  };
};

/** The data payload of a Constructive DB file:profile_table table_schema artifact. */
export type TableSchemaArtifact = {
  version: 1;
  datapackage: { $schema?: string; name: string; resources: TableSchemaResource[] };
  profile: Record<string, ResourceProfile>;
};

export type WorkbookSource = SheetInput | TableSchemaArtifact;

export type InferredForeignKey = ForeignKeyEdge & { confidence: number; matchRatio: number; reason: string };

export type WorkbookInferenceOptions = {
  /** Minimum fraction of distinct observed child keys found in the parent (default 0.8). */
  minMatchRatio?: number;
};

export type WorkbookImportPlan = NormalizedImportPlan & {
  /** Artifacts may sample rows or shorten cells. Use the original sheets to plan an actual write. */
  previewOnly: boolean;
  sheets: SheetInput[];
  tables: ImportTable[];
  mappings: SheetTableMapping[];
  foreignKeys: InferredForeignKey[];
};

type WorkbookTable = { sheet: SheetInput; table: ImportTable; label: string; profile?: ResourceProfile; artifact: boolean };

const KINDS: Record<SchemaKind, FieldKind> = {
  string: 'text', integer: 'integer', number: 'decimal', boolean: 'boolean', date: 'date',
  datetime: 'datetime', time: 'text', any: 'text'
};

function workbookTables(sources: readonly WorkbookSource[]): WorkbookTable[] {
  const names = new Set<string>();
  const nextName = (label: string) => {
    const name = tableName(label, names);
    names.add(name);
    return name;
  };
  return sources.flatMap((source): WorkbookTable[] => {
    if ('csv' in source) {
      const label = source.name;
      const name = nextName(label);
      const table = newImportTable({ tableName: name, databaseName: null, columns: proposeColumns(source.csv) });
      return [{ sheet: { ...source, name }, table: { ...table, label }, label, artifact: false }];
    }
    return source.datapackage.resources.map((resource): WorkbookTable => {
      const label = resource.title.replace(/\.(csv|tsv|xlsx?|ods)$/i, '') || resource.name;
      const name = nextName(label);
      const profile = source.profile[resource.name];
      const taken = new Set<string>();
      const header = resource.schema.fields.map((field) => field.name);
      const fields = resource.schema.fields.map((field, index) => {
        const name = columnName(field.name, taken, `column_${index + 1}`);
        taken.add(name);
        return {
          name, label: field.title ?? field.name, kind: KINDS[field.type], required: field.constraints?.required ?? false,
          ...(field.constraints?.unique ? { unique: true } : {})
        };
      });
      const missing = new Set(resource.schema.missingValues ?? []);
      const records = (profile?.preview ?? []).map((cells, index) => ({
        row: index + (resource.dialect?.header === false ? 1 : 2),
        fields: header.map((_, column) => {
          const value = cells[column];
          return value == null || missing.has(String(value)) ? '' : protectFormulaText(String(value));
        })
      }));
      return { sheet: { name, csv: { header, records } }, table: { name, label, fields, ownerFields: [] }, label, profile, artifact: true };
    });
  });
}

const KEY_PARTS = ['identifier', 'externalid', 'number', 'email', 'region', 'country', 'tenant', 'namespace', 'site', 'code', 'sku', 'key', 'ref', 'id'];
const QUALIFIERS = new Set(['region', 'country', 'tenant', 'namespace', 'site']);
const singular = (name: string) => name.endsWith('ies') ? `${name.slice(0, -3)}y` : name.replace(/(?:ss|us)$|s$/, (end) => end === 's' ? '' : end);
const entityOf = (label: string) => singular(squash(label));
const keyRole = (header: string, entity: string) => KEY_PARTS.find((part) => header === part
  || (header.endsWith(part) && singular(header.slice(0, -part.length)) === entity));
const canonicalRole = (role: string) => ['externalid', 'identifier'].includes(role) ? 'id' : role;

function compatibleKeyKinds(child: FieldKind, parent: FieldKind) {
  if (child === parent) return true;
  return (child === 'integer' || child === 'bigint')
    && (parent === 'integer' || parent === 'bigint' || parent === 'decimal');
}

function inferJoins(tables: WorkbookTable[], minMatchRatio: number): InferredForeignKey[] {
  const prepared = tables.map((entry) => {
    const { sheet, table, profile, artifact } = entry;
    const mapping = table.fields.map((field) => field.name);
    const values = planRows(sheet.csv, table, { table: table.name, mapping, dateOrder: dateOrderOf(sheet.csv, table, { mapping }).order })
      .map((row) => row.values);
    const complete = !artifact || (profile?.row_count_exact !== false && profile?.row_count === values.length);
    const entity = entityOf(entry.label);
    const headers = sheet.csv.header.map(squash);
    const cache = new Map<string, { keys: Set<string>; count: number }>();
    function tuples(indexes: number[], asFields: ImportTable['fields']) {
      const id = JSON.stringify([indexes, asFields.map((field) => field.kind)]);
      const cached = cache.get(id);
      if (cached) return cached;
      const keys = new Set<string>();
      let count = 0;
      const add = (cells: unknown[]) => {
        if (!cells.every(present)) return;
        keys.add(JSON.stringify(cells.map((cell, index) => comparable(cell, asFields[index]))));
        count += 1;
      };
      for (const row of values) add(indexes.map((index) => row[mapping[index]]));
      if (indexes.length === 1 && !complete) {
        for (const cell of profile?.fields[sheet.csv.header[indexes[0]]]?.top ?? []) add([cell]);
      }
      const result = { keys, count };
      cache.set(id, result);
      return result;
    }
    return { ...entry, entity, headers, tuples, values, complete };
  });

  const results: InferredForeignKey[] = [];
  for (const child of prepared) {
    const candidates: Array<{ edge: InferredForeignKey; source: number[]; score: number }> = [];
    for (const parent of prepared) {
      if (child === parent || child.entity === parent.entity) continue;
      const pairs = parent.headers.flatMap((header, to) => {
        const role = keyRole(header, parent.entity);
        if (!role) return [];
        const choices = child.headers.flatMap((name, from) => {
          if (!compatibleKeyKinds(child.table.fields[from].kind, parent.table.fields[to].kind)) return [];
          const sourceRole = keyRole(name, parent.entity);
          const qualified = sourceRole !== undefined && !KEY_PARTS.includes(name)
            && canonicalRole(sourceRole) === canonicalRole(role);
          const shared = name === role && header === role;
          return qualified || shared ? [{ from, to, strength: qualified ? 2 : 0, qualifier: QUALIFIERS.has(role) }] : [];
        }).sort((a, b) => b.strength - a.strength);
        return choices.length && choices[0].strength !== choices[1]?.strength ? [choices[0]] : [];
      });
      function consider(columns: typeof pairs) {
        const source = columns.map(({ from }) => from);
        const target = columns.map(({ to }) => to);
        if (new Set(source).size !== source.length || columns.every((pair) => pair.qualifier)) return;
        const anchored = columns.some((pair) => pair.strength > 0 && !pair.qualifier);
        if (!anchored && columns.length === 1) return;
        const fields = target.map((index) => parent.table.fields[index]);
        const targetKeys = parent.tuples(target, fields);
        const fieldProfile = parent.profile?.fields[parent.sheet.csv.header[target[0]]];
        const unique = parent.complete && targetKeys.count === parent.values.length && targetKeys.keys.size === targetKeys.count
          || (columns.length === 1 && (fields[0].unique || (fieldProfile?.missing === 0
            && fieldProfile.distinct > 0 && fieldProfile.distinct === (parent.profile?.sampled_rows ?? parent.profile?.row_count))));
        if (!unique || !targetKeys.keys.size) return;
        const childKeys = child.tuples(source, fields);
        if (!childKeys.keys.size || (!anchored && childKeys.count <= childKeys.keys.size)) return;
        const overlap = [...childKeys.keys].filter((key) => targetKeys.keys.has(key)).length;
        const matchRatio = overlap / childKeys.keys.size;
        if (matchRatio < minMatchRatio) return;
        const pairNames = columns.map(({ from, to }) => ({
          fromColumn: child.table.fields[from].name, toColumn: parent.table.fields[to].name
        }));
        const confidence = matchRatio * (anchored ? 1 : 0.8) * (parent.complete && child.complete ? 1 : 0.8);
        candidates.push({
          source,
          score: confidence,
          edge: {
            fromTable: child.table.name, toTable: parent.table.name, ...pairNames[0], confidence, matchRatio,
            reason: `Matching key names and ${overlap}/${childKeys.keys.size} observed child keys found in the parent${parent.complete && child.complete ? '' : ' (sampled)'}.`,
            ...(pairNames.length > 1 ? { compositeColumns: pairNames } : {})
          }
        });
      }
      for (const pair of pairs) consider([pair]);
      const covered = new Set(candidates.filter(({ edge }) => edge.toTable === parent.table.name).flatMap(({ source }) => source));
      const remaining = pairs.filter(({ from }) => !covered.has(from));
      for (let first = 0; first < remaining.length; first += 1) {
        for (let second = first + 1; second < remaining.length; second += 1) consider([remaining[first], remaining[second]]);
      }
      if (remaining.length > 2 && !candidates.some(({ edge }) => edge.toTable === parent.table.name && edge.compositeColumns)) {
        consider(remaining);
      }
    }
    for (const candidate of candidates) {
      const competing = candidates.some((other) => other !== candidate && other.source.some((index) => candidate.source.includes(index))
        && (other.score > candidate.score || (other.score === candidate.score && other.source.length <= candidate.source.length)));
      if (!competing) results.push(candidate.edge);
    }
  }
  return results;
}

export function detectWorkbookForeignKeys(sources: readonly WorkbookSource[], options?: WorkbookInferenceOptions): InferredForeignKey[] {
  return inferJoins(workbookTables(sources), matchThreshold(options));
}

function matchThreshold({ minMatchRatio = 0.8 }: WorkbookInferenceOptions = {}) {
  if (!(minMatchRatio > 0 && minMatchRatio <= 1)) throw new RangeError('Use minMatchRatio in (0, 1].');
  return minMatchRatio;
}

export function planWorkbookImport(sources: readonly WorkbookSource[], options?: WorkbookInferenceOptions): WorkbookImportPlan {
  const entries = workbookTables(sources);
  const sheets = entries.map(({ sheet }) => sheet);
  const tables = entries.map(({ table }) => table);
  const mappings = entries.map(({ sheet, table }): SheetTableMapping => {
    const mapping = table.fields.map((field) => field.name);
    return {
      sheetName: sheet.name, targetTable: table.name, table,
      choice: { table: table.name, mapping, dateOrder: dateOrderOf(sheet.csv, table, { mapping }).order }
    };
  });
  const foreignKeys = inferJoins(entries, matchThreshold(options));
  const plan = planNormalizedImport({ sheets, mappings, tables, foreignKeys });
  const previewOnly = entries.some(({ artifact }) => artifact);
  return { ...plan, ready: plan.ready && !previewOnly, previewOnly, sheets, tables, mappings, foreignKeys };
}

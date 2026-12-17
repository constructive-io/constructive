import type { FieldDefault, FieldType } from 'node-type-registry';

const SQL_KEYWORDS = new Set([
  'CURRENT_TIMESTAMP',
  'CURRENT_DATE',
  'CURRENT_TIME',
  'LOCALTIME',
  'LOCALTIMESTAMP',
  'CURRENT_ROLE',
  'CURRENT_USER',
  'SESSION_USER',
  'USER',
  'CURRENT_CATALOG',
  'CURRENT_SCHEMA',
]);

export function fieldTypeToTypeName(t: unknown): string {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  if (typeof t === 'object') {
    const obj = t as { name?: unknown; array_dimensions?: unknown };
    if (typeof obj.name === 'string') {
      const dims =
        typeof obj.array_dimensions === 'number' && obj.array_dimensions > 0
          ? obj.array_dimensions
          : 0;
      return obj.name + '[]'.repeat(dims);
    }
  }
  return '';
}

export function toFieldType(typeName: string): FieldType {
  const raw = (typeName ?? '').trim();
  let base = raw;
  let dims = 0;
  while (base.endsWith('[]')) {
    base = base.slice(0, -2);
    dims += 1;
  }
  base = base.trim();
  const result: FieldType = { name: base };
  if (dims > 0) result.array_dimensions = dims;
  return result;
}

// A type a SQL cast names, as a FieldType: a name, optionally schema-qualified, one of the multi-word names, a modifier
// list and []. Unquoted SQL names fold to lower case.
const CAST_TYPE =
  /^(?:([a-z_][a-z0-9_]*)\s*\.\s*)?([a-z_][a-z0-9_]*(?:\s+(?:varying|precision|with\s+time\s+zone|without\s+time\s+zone))?)\s*(?:\(\s*(\d+(?:\s*,\s*\d+)?)\s*\))?((?:\s*\[\s*\])*)$/i;

function castType(text: string): FieldType | undefined {
  const match = text.trim().match(CAST_TYPE);
  if (!match) return undefined;
  const [, schema, name, mods, dims] = match;
  const type: FieldType = { name: name.toLowerCase().replace(/\s+/g, ' ') };
  if (schema) type.schema = schema.toLowerCase();
  if (mods) type.args = mods.split(',').map((mod) => Number(mod.trim()));
  const arrays = (dims.match(/\[/g) ?? []).length;
  if (arrays > 0) type.array_dimensions = arrays;
  return type;
}

// The operand and the type of a value, a function call or a keyword with a SQL cast after it ('…'::uuid, now()::date).
const CAST_OPERAND = /^('(?:[^']|'')*'|-?\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*\s*\([^()]*\)|[a-zA-Z_]+)\s*::\s*([\s\S]+)$/;

function splitCast(raw: string): { operand: string; type: FieldType } | undefined {
  const match = raw.match(CAST_OPERAND);
  if (!match) return undefined;
  const [, operand, typeText] = match;
  // A bare word before the cast is a keyword (CURRENT_TIMESTAMP::date), never a value written without its quotes.
  if (/^[a-zA-Z_]+$/.test(operand) && !SQL_KEYWORDS.has(operand.toUpperCase())) return undefined;
  const type = castType(typeText);
  return type ? { operand, type } : undefined;
}

const JSON_TYPES = new Set(['json', 'jsonb']);

// The JSON object or array a quoted json value holds ('{}'::jsonb), which the backend takes as the value itself.
function jsonValue(value: unknown): unknown[] | Record<string, unknown> | undefined {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? (parsed as unknown[] | Record<string, unknown>) : undefined;
  } catch {
    // Not JSON: the backend refuses the text and says why.
    return undefined;
  }
}

// The text of a single-quoted SQL string, with each doubled quote read as one.
const unquoted = (quoted: string): string => quoted.slice(1, -1).replace(/''/g, "'");

/**
 * The kind of SQL expression a default written as text is, when it is one a field default cannot hold: a CASE
 * expression, a subquery, or a quoted value or a function call that an operator joins to more. Read as a plain value,
 * such text would become the default itself, and a text column would store the expression as written.
 */
export function sqlExpressionKind(def: unknown): string | undefined {
  if (typeof def !== 'string') return undefined;
  const raw = def.trim();
  if (/^case\s[\s\S]*\bwhen\b[\s\S]*\bthen\b[\s\S]*\bend$/i.test(raw)) return 'a CASE expression';
  if (/^\(\s*select\s[\s\S]*\)$/i.test(raw)) return 'a subquery';
  if (/^('(?:[^']|'')*'|[a-z_][a-z0-9_]*\([^()]*\))\s*(?:\|\||[-+*/%])\s*\S/i.test(raw)) return 'an expression with an operator';
  return undefined;
}

/** The forms of a default written as text, for a message that refuses another. */
export const DEFAULT_FORMS = "a plain value (draft, 42, true), a function call (now()), a keyword (CURRENT_TIMESTAMP), or a value with its type ('…'::uuid)";

function parseScalarLiteral(token: string): string | number | boolean | null {
  const t = token.trim();
  if (t === '') return '';
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t.toLowerCase() === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t.length > 1 && t.startsWith("'") && t.endsWith("'")) return unquoted(t);
  if (t.length > 1 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1);
  return t;
}

export function toFieldDefault(def?: string | number | boolean | null): FieldDefault | undefined {
  if (def === undefined || def === null) return undefined;
  // A number or a boolean is a constant, sent as the value it is.
  if (typeof def === 'number' || typeof def === 'boolean') return { value: def };
  const raw = String(def).trim();
  if (raw === '') return undefined;

  // SQL text with a cast ('…'::uuid) is its operand and the type the cast names; '…'::uuid is not a uuid value.
  const cast = splitCast(raw);
  if (cast) {
    const operand = toFieldDefault(cast.operand);
    if (operand && !('cast' in operand)) {
      const json = JSON_TYPES.has(cast.type.name) && !cast.type.array_dimensions ? jsonValue(operand.value) : undefined;
      return { ...operand, ...(json === undefined ? {} : { value: json }), cast: cast.type };
    }
  }

  if (SQL_KEYWORDS.has(raw.toUpperCase())) {
    return { sql_keyword: raw.toUpperCase() };
  }

  const fnMatch = raw.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([\s\S]*)\)$/);
  if (fnMatch) {
    const fnName = fnMatch[1];
    const argsRaw = fnMatch[2].trim();
    const result: FieldDefault = { function: fnName };
    if (argsRaw !== '') {
      const args = argsRaw.split(',').map((a) => parseScalarLiteral(a));
      if (args.length > 0) result.args = args;
    }
    return result;
  }

  if (raw === 'true') return { value: true };
  if (raw === 'false') return { value: false };
  if (/^-?\d+(\.\d+)?$/.test(raw)) return { value: Number(raw) };

  if (raw.length > 1 && raw.startsWith("'") && raw.endsWith("'")) return { value: unquoted(raw) };
  if (raw.length > 1 && raw.startsWith('"') && raw.endsWith('"')) return { value: raw.slice(1, -1) };

  return { value: raw };
}

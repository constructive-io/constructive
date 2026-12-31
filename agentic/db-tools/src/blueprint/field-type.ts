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

// The index after the closing quote of the SQL string that opens at `start` ('' inside it is a quote); -1 if unclosed.
function quotedEnd(raw: string, start: number): number {
  for (let i = start + 1; i < raw.length; i++) {
    if (raw[i] !== "'") continue;
    if (raw[i + 1] === "'") {
      i++;
      continue;
    }
    return i + 1;
  }
  return -1;
}

function parenthesizedEnd(raw: string, start: number): number {
  let depth = 0;
  for (let i = start; i < raw.length; i++) {
    if (raw[i] === "'") {
      const end = quotedEnd(raw, i);
      if (end < 0) return -1;
      i = end - 1;
    } else if (raw[i] === '(') {
      depth++;
    } else if (raw[i] === ')' && --depth === 0) {
      return i + 1;
    }
  }
  return -1;
}

const CALL_START = /^[a-zA-Z_][a-zA-Z0-9_]*\s*\(/;

// Where the leading operand of SQL text ends: after a quoted string, or after a whole function call, with the quotes and
// nested calls inside it. -1 when the text starts with neither, or the call is never closed.
function operandEnd(raw: string): number {
  if (raw.startsWith("'")) return quotedEnd(raw, 0);
  const start = raw.match(CALL_START);
  return start ? parenthesizedEnd(raw, start[0].length - 1) : -1;
}

// Text split at the commas that are outside quotes and parentheses.
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") {
      const end = quotedEnd(text, i);
      if (end < 0) break;
      i = end - 1;
    } else if (text[i] === '(') {
      depth++;
    } else if (text[i] === ')') {
      depth--;
    } else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

// A function call that is the whole text: its name, and its arguments as written.
function functionCall(raw: string): { name: string; args: string[] } | undefined {
  if (raw.startsWith("'") || operandEnd(raw) !== raw.length) return undefined;
  const open = raw.indexOf('(');
  const inner = raw.slice(open + 1, -1);
  return { name: raw.slice(0, open).trim(), args: inner.trim() === '' ? [] : topLevelParts(inner) };
}

// The operand and the type of a value, a function call or a keyword with a SQL cast after it ('…'::uuid, now()::date).
function splitCast(raw: string): { operand: string; type: FieldType } | undefined {
  let end = operandEnd(raw);
  if (end < 0) {
    const simple = raw.match(/^(-?\d+(?:\.\d+)?|[a-zA-Z_]+)(?=\s*::)/);
    // A bare word before the cast is a keyword (CURRENT_TIMESTAMP::date), never a value written without its quotes.
    if (!simple || (/^[a-zA-Z_]+$/.test(simple[1]) && !SQL_KEYWORDS.has(simple[1].toUpperCase()))) return undefined;
    end = simple[1].length;
  }
  const rest = raw.slice(end).match(/^\s*::\s*([\s\S]+)$/);
  const type = rest ? castType(rest[1]) : undefined;
  return type ? { operand: raw.slice(0, end), type } : undefined;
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

const CTE_START = /^(?:[a-z_][a-z0-9_$]*|"(?:[^"]|"")+")\s*(?:\([^()]*\)\s*)?as\b\s*(?:(?:not\s+)?materialized\s*)?\(/i;

function isCteQuery(expression: string): boolean {
  const withClause = expression.match(/^with\s+(?:recursive\s+)?/i);
  if (!withClause) return false;
  let rest = expression.slice(withClause[0].length);
  for (;;) {
    const clause = rest.match(CTE_START);
    if (!clause) return false;
    const end = parenthesizedEnd(rest, clause[0].length - 1);
    if (end < 0) return false;
    rest = rest.slice(end).trimStart();
    if (!rest.startsWith(',')) return /^(?:select|values|table)(?=\s|\()/i.test(rest);
    rest = rest.slice(1).trimStart();
  }
}

/**
 * The kind of SQL expression a default written as text is, when it is one a field default cannot hold: a CASE
 * expression, a subquery, or a quoted value or a function call that an operator joins to more. Read as a plain value,
 * such text would become the default itself, and a text column would store the expression as written.
 */
export function sqlExpressionKind(def: unknown): string | undefined {
  if (typeof def !== 'string') return undefined;
  const raw = def.trim();
  let expression = raw;
  while (expression.startsWith('(') && parenthesizedEnd(expression, 0) === expression.length) {
    expression = expression.slice(1, -1).trim();
  }
  if (/^case\s[\s\S]*\bwhen\b[\s\S]*\bthen\b[\s\S]*\bend$/i.test(expression)) return 'a CASE expression';
  if ((expression !== raw && /^select(?=\s|\()/i.test(expression)) || isCteQuery(expression)) return 'a subquery';
  // A quoted value, or a call written as code (no space before its parenthesis, so "Sale (50%) - x" stays text).
  const operand = /^('|[a-z_][a-z0-9_]*\()/i.test(raw) ? operandEnd(raw) : -1;
  if (operand > 0 && /^\s*(?:\|\||[-+*/%])\s*\S/.test(raw.slice(operand))) return 'an expression with an operator';
  return undefined;
}

const TIME_WORDS = new Set(['now', 'today', 'tomorrow', 'yesterday']);
const TIME_TYPE = /^(date|timetz|timestamptz|time|timestamp)(\s+with(out)?\s+time\s+zone)?(\s*\(\s*\d+\s*\))?$/i;

/**
 * The time word a default written as text is (now, today, tomorrow, yesterday), when the field or the default's cast
 * is a date or time type. Postgres reads such a word once, when the column is added, so every row would get that moment.
 */
export function fixedMomentWord(def: unknown, type: unknown): string | undefined {
  if (typeof def !== 'string') return undefined;
  const parsed = toFieldDefault(def);
  const word = typeof parsed?.value === 'string' ? parsed.value.trim().toLowerCase() : undefined;
  if (!word || !TIME_WORDS.has(word)) return undefined;
  const typeName = parsed?.cast ? fieldTypeToTypeName(parsed.cast) : typeof type === 'string' ? type.trim() : fieldTypeToTypeName(type);
  return TIME_TYPE.test(typeName) ? word : undefined;
}

/** Why a time word is refused as a default, and what to give instead. */
export const fixedMomentWords = (word: string): string =>
  `"${word}" is read once, when the field is created, so every row would get that moment: give now() for the time of each insert, or CURRENT_DATE for its date`;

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

type DefaultArg = NonNullable<FieldDefault['args']>[number];

// An argument of a call: a nested call, a value with a cast or a keyword is the default it is, so it is sent as SQL and
// not as text ('gen_random_bytes(16)' as a string would make every row's value the same); anything else is a constant.
function argument(text: string): DefaultArg {
  const nested = functionCall(text) || splitCast(text) || SQL_KEYWORDS.has(text.toUpperCase()) ? toFieldDefault(text) : undefined;
  if (nested) return nested;
  const scalar = parseScalarLiteral(text);
  // NULL goes as a value: the backend builds SQL from a bare string, number or boolean argument, but not from a bare null.
  return scalar === null ? { value: null } : scalar;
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

  const call = functionCall(raw);
  if (call) {
    const result: FieldDefault = { function: call.name };
    if (call.args.length > 0) result.args = call.args.map(argument);
    return result;
  }

  if (raw === 'true') return { value: true };
  if (raw === 'false') return { value: false };
  if (/^-?\d+(\.\d+)?$/.test(raw)) return { value: Number(raw) };

  if (raw.length > 1 && raw.startsWith("'") && raw.endsWith("'")) return { value: unquoted(raw) };
  if (raw.length > 1 && raw.startsWith('"') && raw.endsWith('"')) return { value: raw.slice(1, -1) };

  return { value: raw };
}

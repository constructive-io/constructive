// A computed column: a field Postgres computes from the other fields of its
// own row (GENERATED ALWAYS AS (…) STORED or VIRTUAL). create_field sends the
// expression in the backend's FieldGeneration form, and the backend keeps the
// Postgres syntax tree it builds from that form. This module checks an
// expression against what Postgres takes before anything changes, and prints
// either form as the same SQL text, so what was asked for and what was stored
// can be compared.

import { listed, nearestName, type ToolFailure } from '@agentic-kit/harness';

import { DESCRIBE_SCHEMA } from './failure';
import type { ComputedFormulas } from './host';
import { normalizeType } from './schema-model/normalize';
import { notFound, type ResolvedTable, storedName } from './schema-resolve';

/** How Postgres keeps a computed column: computed when its row is written (`stored`), or each time it is read (`virtual`). */
export type GenerationStorage = 'stored' | 'virtual';

/** The type an expression's value is cast to, in the shape of a field type. */
export type GenerationCast = { name: string; schema?: string; args?: Array<string | number>; array_dimensions?: number };

/**
 * A computed column's expression in the backend's FieldGeneration form, as create_field takes it. Plain text, a
 * number or a boolean is a constant; an object reads a field, holds a value, applies an operator, calls a function or
 * picks a value by case, and any of those can carry a cast. IN and BETWEEN take a list on the right. The word operators
 * (AND, OR, NOT, IN, BETWEEN, LIKE, ILIKE), `array`, `subscript` and `of` need a backend that builds them, which the
 * host says with `computedFormulas`.
 */
export type GenerationExpression =
  | string
  | number
  | boolean
  | { column: string; cast?: GenerationCast }
  | { value: unknown; cast?: GenerationCast }
  | { operator: string; left?: GenerationExpression; right: GenerationExpression | GenerationExpression[]; cast?: GenerationCast }
  | { function: string; schema?: string; args?: GenerationExpression[]; cast?: GenerationCast }
  | { case: GenerationWhen | GenerationWhen[]; else?: GenerationExpression; cast?: GenerationCast }
  | { array: GenerationExpression[]; cast?: GenerationCast }
  | { subscript: GenerationExpression; of: GenerationExpression; cast?: GenerationCast }
  | { of: GenerationExpression; cast: GenerationCast };

export type GenerationWhen = { when: GenerationExpression; then: GenerationExpression };

type Node = Record<string, unknown>;

const isObject = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value);
const quoted = (words: readonly string[]): string[] => words.map((word) => `"${word}"`);

// ---- the shape of an expression ----------------------------------------

const BASIC_KINDS = ['column', 'value', 'operator', 'function', 'case'] as const;
const KINDS = [...BASIC_KINDS, 'array', 'subscript', 'of'] as const;
type Kind = (typeof KINDS)[number];

const KEYS: Record<Kind, readonly string[]> = {
  column: ['column', 'cast'],
  value: ['value', 'cast'],
  operator: ['operator', 'left', 'right', 'cast'],
  function: ['function', 'schema', 'args', 'cast'],
  case: ['case', 'else', 'cast'],
  array: ['array', 'cast'],
  subscript: ['subscript', 'of', 'cast'],
  of: ['of', 'cast'],
};
const CAST_KEYS = ['name', 'schema', 'args', 'array_dimensions'];

// Keys of the backend's form that a computed column cannot use, and why.
const REFUSED_KEYS: Record<string, string> = {
  sql_keyword:
    'is not taken here: CURRENT_DATE, CURRENT_TIMESTAMP and CURRENT_USER change from one write to the next, and Postgres computes a column only from what stays the same for its row',
  expression: 'is not taken here: write the expression with column, value, operator, function and case rather than as a Postgres syntax tree',
};

// Functions the backend's allowlist takes (ast_validate.default_allowed_functions) that Postgres refuses in a
// computed column, checked against the pg_proc of Postgres 18: every form of each is stable or volatile, an
// aggregate or window function, or returns a set. A function with immutable forms beside others (date_part,
// to_timestamp, length) is left to the database, which knows the types of its arguments.
const CHANGING = new Set([
  'now', 'clock_timestamp', 'statement_timestamp', 'transaction_timestamp', 'timeofday', 'make_timestamptz',
  'random', 'gen_random_uuid', 'uuidv7', 'uuid_generate_v4', 'gen_random_bytes', 'pg_notify',
  'concat', 'concat_ws', 'format', 'array_to_string', 'to_char', 'to_date', 'to_number',
  'to_json', 'to_jsonb', 'json_build_array', 'json_build_object', 'jsonb_build_array', 'jsonb_build_object',
]);
const MANY_ROWS = new Set([
  'count', 'sum', 'avg', 'min', 'max', 'array_agg', 'jsonb_agg', 'string_agg', 'bool_and', 'bool_or', 'jsonb_object_agg', 'json_object_agg',
  'row_number', 'rank', 'dense_rank', 'percent_rank', 'cume_dist', 'ntile', 'lag', 'lead', 'first_value', 'last_value', 'nth_value',
]);
const MANY_VALUES = new Set(['unnest', 'jsonb_each', 'jsonb_each_text', 'jsonb_array_elements', 'jsonb_array_elements_text', 'jsonb_object_keys', 'regexp_matches']);

const INSTEAD: Record<string, string> = {
  concat: 'join text with the || operator instead',
  concat_ws: 'join text with the || operator instead',
  format: 'join text with the || operator instead',
  now: 'to keep when a row was written, give a plain field the default now() instead',
  gen_random_uuid: 'to give each row its own id, give a plain field the default gen_random_uuid() instead',
  min: 'to pick between values of the same row, use least() instead',
  max: 'to pick between values of the same row, use greatest() instead',
};

function functionProblem(name: string): string | undefined {
  const fn = name.toLowerCase();
  if (CHANGING.has(fn)) {
    return `${fn}() can give another value for the same row (it depends on the time, the session or chance), and Postgres computes a column only with functions that always give the same result${INSTEAD[fn] ? `: ${INSTEAD[fn]}` : ''}`;
  }
  if (MANY_ROWS.has(fn)) return `${fn}() works over many rows, and a computed column reads only its own row${INSTEAD[fn] ? `: ${INSTEAD[fn]}` : ''}`;
  if (MANY_VALUES.has(fn)) return `${fn}() gives many values, and a computed column holds one`;
  return undefined;
}

// Operators that give true or false, and the arithmetic ones, for the type a field needs.
const COMPARISONS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '~~', '!~~', '~~*', '!~~*', '~', '~*', '!~', '!~*', '@>', '<@', '&&', '?', '?|', '?&']);
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '^']);

const PREDICATE_OPERATORS = new Set(['IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM']);
const LIST_OPERATORS = new Set(['IN', 'NOT IN', 'BETWEEN', 'NOT BETWEEN']);
// The operators only a backend with full formulas builds, all of which give true or false.
const WORD_OPERATORS = new Set(['AND', 'OR', 'NOT', ...LIST_OPERATORS, 'LIKE', 'NOT LIKE', 'ILIKE', 'NOT ILIKE']);

// What a backend with basic formulas takes in place of a part it does not build.
const BASIC_INSTEAD: Record<string, string> = {
  LIKE: 'use the operator ~~, which is LIKE',
  'NOT LIKE': 'use the operator !~~, which is NOT LIKE',
  ILIKE: 'use the operator ~~*, which is ILIKE',
  'NOT ILIKE': 'use the operator !~~*, which is NOT ILIKE',
  array: 'give a list of constants as {"value": [...]}',
  subscript: 'read a JSON value with the operator -> or ->>',
  of: 'give the cast on the expression itself',
};
const basicOnly = (part: string): string =>
  `"${part}" is not taken yet by the backend this app is on: ${BASIC_INSTEAD[part] ?? 'write the condition with case, whose else also answers for an empty value'}`;

const MAX_DEPTH = 32;
const NAME = /^[A-Za-z_][A-Za-z0-9_$]*$/;
// The characters of a Postgres operator.
const OPERATOR = /^[+\-*/<>=~!@#%^&|`?]{1,63}$/;
const symbolicOperator = (operator: string): boolean =>
  OPERATOR.test(operator) &&
  !operator.includes('--') &&
  !operator.includes('/*') &&
  (operator.length === 1 || !/[-+]$/.test(operator) || /[~!@#%^&|`?]/.test(operator));

type Path = Array<string | number>;

class ShapeProblem extends Error {
  constructor(
    readonly at: Path,
    message: string,
  ) {
    super(message);
  }
}

function keyProblem(key: string, what: string, keys: readonly string[]): string {
  const nearest = nearestName(key, keys);
  return nearest ? `"${key}" is not a key of ${what}: use "${nearest}"` : `"${key}" is not a key of ${what}: its keys are ${listed(quoted(keys))}`;
}

function castShape(cast: unknown, at: Path): void {
  if (!isObject(cast)) throw new ShapeProblem(at, 'is the type to cast to, such as {"name": "numeric"}');
  const extra = Object.keys(cast).find((key) => !CAST_KEYS.includes(key));
  if (extra !== undefined) throw new ShapeProblem(at, keyProblem(extra, 'a cast', CAST_KEYS));
  if (typeof cast.name !== 'string' || !NAME.test(cast.name)) {
    throw new ShapeProblem([...at, 'name'], 'names a type in one word, such as numeric, integer, float8, text or boolean');
  }
  if (cast.schema !== undefined && (typeof cast.schema !== 'string' || !NAME.test(cast.schema))) {
    throw new ShapeProblem([...at, 'schema'], 'names the schema of the type');
  }
  // A text argument is a word, such as Point in geometry(Point, 4326).
  if (cast.args !== undefined && !(Array.isArray(cast.args) && cast.args.every((arg) => typeof arg === 'number' || (typeof arg === 'string' && NAME.test(arg))))) {
    throw new ShapeProblem([...at, 'args'], 'lists the arguments of the type, numbers or single words, such as [10, 2] for numeric(10, 2)');
  }
  const dims = cast.array_dimensions;
  if (dims !== undefined && !(typeof dims === 'number' && Number.isInteger(dims) && dims >= 1 && dims <= 6)) {
    throw new ShapeProblem([...at, 'array_dimensions'], 'is a whole number from 1 to 6');
  }
}

// Each expression of a list, such as the arguments of a function.
function shapes(list: unknown[], at: Path, depth: number, columns: string[], formulas: ComputedFormulas): void {
  list.forEach((item, index) => shape(item, [...at, index], depth + 1, columns, formulas));
}

// One expression and everything inside it, in the order the backend reads them; the fields it names go to `columns`.
function shape(node: unknown, at: Path, depth: number, columns: string[], formulas: ComputedFormulas): void {
  if (depth > MAX_DEPTH) throw new ShapeProblem(at, `nests more than ${MAX_DEPTH} levels`);
  if (typeof node === 'string' || typeof node === 'boolean') return;
  if (typeof node === 'number') {
    if (!Number.isFinite(node)) throw new ShapeProblem(at, 'is not a finite number');
    return;
  }
  if (node === null || node === undefined) throw new ShapeProblem(at, 'null is not an expression: give {"value": null} for SQL NULL');
  if (Array.isArray(node)) {
    throw new ShapeProblem(at, 'a list is not an expression: give a list as {"value": [...]}, and the arguments of a function in its "args"');
  }
  if (!isObject(node)) throw new ShapeProblem(at, 'is not an expression');

  const keys = Object.keys(node);
  const refused = keys.find((key) => Object.hasOwn(REFUSED_KEYS, key));
  if (refused !== undefined) throw new ShapeProblem(at, `"${refused}" ${REFUSED_KEYS[refused]}`);
  const taken: readonly Kind[] = formulas === 'full' ? KINDS : BASIC_KINDS;
  // A subscript reads an element "of" an expression, so the two are one kind.
  const kinds = KINDS.filter((kind) => Object.hasOwn(node, kind) && !(kind === 'of' && Object.hasOwn(node, 'subscript')));
  if (kinds.length === 0) {
    const near = keys.map((key) => [key, nearestName(key, taken)] as const).find(([, nearest]) => nearest !== undefined);
    throw new ShapeProblem(at, near ? `"${near[0]}" is not a key of an expression: use "${near[1]}"` : `an expression has one of the keys ${listed(quoted(taken), 'or')}`);
  }
  const untaken = kinds.find((kind) => !taken.includes(kind));
  if (untaken !== undefined) throw new ShapeProblem(at, basicOnly(untaken));
  if (kinds.length > 1) {
    throw new ShapeProblem(at, `an expression has one of the keys ${listed(quoted(taken), 'or')}, not ${listed(quoted(kinds))} together: nest one in the other`);
  }
  const [kind] = kinds;
  const extra = keys.find((key) => !KEYS[kind].includes(key));
  if (extra !== undefined) throw new ShapeProblem(at, keyProblem(extra, `a ${kind} expression`, KEYS[kind]));
  if (node.cast !== undefined) castShape(node.cast, [...at, 'cast']);

  if (kind === 'column') {
    const name = node.column;
    if (typeof name !== 'string' || name.trim() === '' || name.length > 63) throw new ShapeProblem([...at, 'column'], 'names a field of the table');
    if (!columns.includes(name)) columns.push(name);
    return;
  }
  if (kind === 'value') {
    const value = node.value;
    const cast = isObject(node.cast) ? node.cast : undefined;
    if (isObject(value) && !cast) throw new ShapeProblem([...at, 'value'], 'an object is a value only with the type it is, such as "cast": {"name": "jsonb"}');
    // A list becomes a Postgres array of plain values, unless a cast to a type that is not an array (jsonb) takes it as JSON.
    if (Array.isArray(value) && !(cast && cast.array_dimensions === undefined)) {
      const index = value.findIndex((item) => item !== null && typeof item === 'object');
      if (index >= 0) throw new ShapeProblem([...at, 'value', index], 'a list value holds plain values: give nested data with "cast": {"name": "jsonb"}');
    }
    return;
  }
  if (kind === 'operator') {
    const operator = node.operator;
    const word = typeof operator === 'string' && WORD_OPERATORS.has(operator);
    const predicate = typeof operator === 'string' && (PREDICATE_OPERATORS.has(operator) || (word && operator !== 'NOT'));
    if (typeof operator !== 'string' || !(symbolicOperator(operator) || predicate || word)) {
      const upper = typeof operator === 'string' ? operator.toUpperCase() : '';
      const known = PREDICATE_OPERATORS.has(upper) || (formulas === 'full' && WORD_OPERATORS.has(upper));
      const examples = formulas === 'full' ? '=, <>, <, >, +, -, *, /, ||, AND, OR, NOT, IN, BETWEEN, LIKE or IS DISTINCT FROM' : '=, <>, <, >, +, -, *, /, || or IS DISTINCT FROM';
      throw new ShapeProblem([...at, 'operator'], `${JSON.stringify(operator)} is not an operator: ${known ? `write it in capitals, "${upper}"` : `give one such as ${examples}`}`);
    }
    if (word && formulas !== 'full') throw new ShapeProblem([...at, 'operator'], basicOnly(operator));
    if (!Object.hasOwn(node, 'right')) throw new ShapeProblem(at, 'an operator needs "right", and "left" unless it comes first (as in -x)');
    if (predicate && !Object.hasOwn(node, 'left')) throw new ShapeProblem(at, `${operator} needs both "left" and "right"`);
    if (operator === 'NOT' && Object.hasOwn(node, 'left')) throw new ShapeProblem(at, 'NOT comes first, so it takes "right" and no "left"');
    if (Object.hasOwn(node, 'left')) shape(node.left, [...at, 'left'], depth + 1, columns, formulas);
    if (!LIST_OPERATORS.has(operator)) return shape(node.right, [...at, 'right'], depth + 1, columns, formulas);
    const bounds = operator.endsWith('BETWEEN');
    if (!Array.isArray(node.right) || (bounds ? node.right.length !== 2 : node.right.length === 0)) {
      throw new ShapeProblem([...at, 'right'], `${operator} takes a list here: ${bounds ? 'the lower and the upper bound' : 'the values to look for'}`);
    }
    return shapes(node.right, [...at, 'right'], depth, columns, formulas);
  }
  if (kind === 'function') {
    const name = node.function;
    if (typeof name !== 'string' || !NAME.test(name)) throw new ShapeProblem([...at, 'function'], 'names a function, such as lower or round');
    const schema = node.schema;
    if (schema !== undefined && (typeof schema !== 'string' || !NAME.test(schema))) throw new ShapeProblem([...at, 'schema'], 'names the schema of the function');
    const why = schema === undefined || schema === 'pg_catalog' ? functionProblem(name) : undefined;
    if (why) throw new ShapeProblem([...at, 'function'], why);
    if (node.args !== undefined) {
      if (!Array.isArray(node.args)) throw new ShapeProblem([...at, 'args'], 'lists the arguments of the function');
      shapes(node.args, [...at, 'args'], depth, columns, formulas);
    }
    return;
  }
  if (kind === 'array') {
    if (!Array.isArray(node.array)) throw new ShapeProblem([...at, 'array'], 'lists the expressions the array holds');
    return shapes(node.array, [...at, 'array'], depth, columns, formulas);
  }
  if (kind === 'subscript' || kind === 'of') {
    if (!Object.hasOwn(node, 'of')) throw new ShapeProblem(at, 'a subscript needs "of", the array or JSON value it reads');
    if (kind === 'of' && node.cast === undefined) throw new ShapeProblem(at, '"of" goes with "cast", the type to give the expression, or with "subscript"');
    shape(node.of, [...at, 'of'], depth + 1, columns, formulas);
    if (kind === 'subscript') shape(node.subscript, [...at, 'subscript'], depth + 1, columns, formulas);
    return;
  }
  const many = Array.isArray(node.case);
  const items: unknown[] = many ? (node.case as unknown[]) : [node.case];
  if (items.length === 0) throw new ShapeProblem([...at, 'case'], 'needs at least one {"when": …, "then": …}');
  items.forEach((item, index) => {
    const where = many ? [...at, 'case', index] : [...at, 'case'];
    if (!isObject(item)) throw new ShapeProblem(where, 'is a {"when": …, "then": …} pair');
    const odd = Object.keys(item).find((key) => key !== 'when' && key !== 'then');
    if (odd !== undefined) throw new ShapeProblem(where, keyProblem(odd, 'a case', ['when', 'then']));
    if (!Object.hasOwn(item, 'when') || !Object.hasOwn(item, 'then')) throw new ShapeProblem(where, 'needs both "when" and "then"');
    shape(item.when, [...where, 'when'], depth + 1, columns, formulas);
    shape(item.then, [...where, 'then'], depth + 1, columns, formulas);
  });
  if (Object.hasOwn(node, 'else')) shape(node.else, [...at, 'else'], depth + 1, columns, formulas);
}

/** What a computed column's expression reads, or the first problem with its shape and where it is (`left.args.0`). */
export type GenerationRead =
  | {
      kind: 'ok';
      /** The fields it names, each once. */
      columns: string[];
      /** The operator at its top, when that decides the kind of its result. */
      gives?: { result: 'boolean' | 'arithmetic'; operator: string };
    }
  | { kind: 'failed'; at: string; problem: string };

export function readGeneration(expression: unknown, formulas: ComputedFormulas = 'full'): GenerationRead {
  const columns: string[] = [];
  try {
    shape(expression, [], 0, columns, formulas);
  } catch (err) {
    if (err instanceof ShapeProblem) return { kind: 'failed', at: err.at.join('.'), problem: err.message };
    throw err;
  }
  const top = isObject(expression) && expression.cast === undefined && typeof expression.operator === 'string' && (expression.operator === 'NOT' || Object.hasOwn(expression, 'left')) ? expression.operator : undefined;
  const result = top === undefined ? undefined : COMPARISONS.has(top) || PREDICATE_OPERATORS.has(top) || WORD_OPERATORS.has(top) ? 'boolean' : ARITHMETIC.has(top) ? 'arithmetic' : undefined;
  return { kind: 'ok', columns, ...(top !== undefined && result ? { gives: { result, operator: top } } : {}) };
}

// ---- checks before create_field changes anything ------------------------

/** create_field's input, as far as a computed column goes. */
export type ComputedFieldParams = {
  field_name: string;
  type: string;
  default_value?: unknown;
  is_unique?: boolean;
  generation_expression?: Record<string, unknown>;
  generation_type?: GenerationStorage;
};

// Types Postgres builds in. A virtual computed column takes only these, and reads only fields of these: Postgres 18
// refuses a user-defined type there. The platform's own types (email, url, image, upload) are domains and citext is
// an extension, so neither is built in.
const BUILT_IN = new Set([
  'text', 'varchar', 'char', 'name', 'integer', 'smallint', 'bigint', 'numeric', 'real', 'double precision', 'boolean',
  'date', 'time', 'timetz', 'timestamp', 'timestamptz', 'interval', 'json', 'jsonb', 'uuid', 'inet', 'cidr', 'macaddr',
  'macaddr8', 'bytea', 'money', 'bit', 'varbit', 'tsvector', 'tsquery', 'xml', 'point', 'line', 'lseg', 'box', 'path',
  'polygon', 'circle', 'oid',
]);
const TEXT = new Set(['text', 'varchar', 'char', 'name', 'citext']);

/** A normalised type name without its array dimensions and arguments: `numeric(10,2)[]` is numeric. */
const baseType = (type: string): string => type.replace(/(\[\])+$/, '').replace(/\s*\(.*\)$/, '').trim();
const builtIn = (type: string): boolean => BUILT_IN.has(baseType(type));

const STORED_HINT = 'Make it stored (generation_type "stored", the default).';
const SHAPE_HINT =
  'Write the expression from column, value, operator, function and case, for example {"operator": ">", "left": {"column": "amount"}, "right": 50000}.';

const invalid = (message: string, hint?: string): ToolFailure => ({ code: 'invalid-input', message, ...(hint ? { hint } : {}) });

/**
 * What stops create_field from making the computed column it is asked for, from its input alone, or null when
 * nothing does or the field is not computed. `formulas` is what the backend builds, as the host says.
 * `computedFieldReads` checks the fields it reads against the table.
 */
export function computedFieldProblem(params: ComputedFieldParams, formulas: ComputedFormulas): ToolFailure | null {
  const expression = params.generation_expression;
  if (expression === undefined) {
    if (params.generation_type === undefined) return null;
    return invalid('generation_type says how a computed column is kept, and without generation_expression the field is not computed.', 'Give generation_expression too, or leave generation_type out.');
  }
  if (params.default_value !== undefined && params.default_value !== null) {
    return invalid('A computed column takes no default: the database computes each of its values from generation_expression.', 'Leave default_value out.');
  }
  const read = readGeneration(expression, formulas);
  if (read.kind === 'failed') return invalid(`generation_expression${read.at ? `.${read.at}` : ''}: ${read.problem}.`, SHAPE_HINT);

  const type = normalizeType(params.type);
  if (params.generation_type === 'virtual') {
    if (params.is_unique) return invalid('Postgres cannot index a virtual computed column, so it cannot be unique.', `${STORED_HINT} Or leave is_unique off.`);
    if (!builtIn(type)) {
      return invalid(`A virtual computed column takes a type built into Postgres, and "${params.type}" is not one.`, `${STORED_HINT} Or give a built-in type such as text, integer, numeric or boolean.`);
    }
  }
  const gives = read.gives;
  if (gives?.result === 'boolean' && type !== 'boolean' && !TEXT.has(baseType(type))) {
    return invalid(`generation_expression uses "${gives.operator}", which gives true or false, so the field takes type boolean, not "${params.type}".`, 'Give type boolean.');
  }
  if (gives?.result === 'arithmetic' && type === 'boolean') {
    return invalid(
      `generation_expression computes with "${gives.operator}", which does not give true or false, so the field cannot be boolean.`,
      'Give the type of its result, such as integer or numeric, or compare the result, as in {"operator": ">", "left": …, "right": 0}.',
    );
  }
  return null;
}

/**
 * What stops the expression from reading the fields it names in `table`: a field the table does not have, the field
 * being added, a field that is computed itself, or, for a virtual column, a field of a type Postgres does not build
 * in. Null when nothing does, the field is not computed, or the input has a problem `computedFieldProblem` names.
 */
export function computedFieldReads(params: ComputedFieldParams, table: ResolvedTable): ToolFailure | null {
  if (params.generation_expression === undefined) return null;
  const read = readGeneration(params.generation_expression);
  if (read.kind === 'failed') return null;
  const own = new Set([params.field_name, storedName(params.field_name) ?? params.field_name]);
  const names = table.fields.map((field) => field.name);
  for (const column of read.columns) {
    if (own.has(column)) return invalid(`A computed column cannot read itself, and generation_expression reads "${column}", the field this call adds.`, 'Name the fields it is computed from.');
    const field = table.fields.find((candidate) => candidate.name === column);
    if (!field) {
      const fields = names.length ? ` Its fields are ${listed(quoted(names))}.` : '';
      return notFound('Field', column, `generation_expression reads the field "${column}", which table "${table.name}" does not have.${fields}`, names);
    }
    if (field.generated) {
      return {
        ...invalid(`generation_expression reads "${column}", which is computed itself, and Postgres computes a column only from fields that are not.`, `Read the fields "${column}" is computed from instead.`),
        calls: [DESCRIBE_SCHEMA],
      };
    }
    if (params.generation_type === 'virtual' && field.type !== undefined && !builtIn(field.type)) {
      return invalid(`A virtual computed column reads only fields of types built into Postgres, and "${column}" is of type ${field.type}.`, STORED_HINT);
    }
  }
  return null;
}

/** The plan's note on a computed column: what the database sets it to, from which fields, and when. */
export function computedFieldNote(params: ComputedFieldParams): string | undefined {
  if (params.generation_expression === undefined) return undefined;
  const read = readGeneration(params.generation_expression);
  const formula = generationFormula(params.generation_expression);
  const storage = params.generation_type ?? 'stored';
  const from = read.kind === 'ok' && read.columns.length ? ` from ${listed(quoted(read.columns))}` : '';
  const when = storage === 'stored' ? 'each time a row is written' : 'each time it is read';
  return `A computed column (${storage}), read-only: the database sets ${params.field_name} to ${formula ?? 'the expression given'}${from} ${when}.`;
}

/** A computed column as read back: how it is kept, and its formula (the expression as SQL) when this package can print it. */
export function generationOf(storage: unknown, expression: unknown): { storage: GenerationStorage; formula?: string } {
  const formula = generationFormula(expression);
  return { storage: storage === 'virtual' ? 'virtual' : 'stored', ...(formula === undefined ? {} : { formula }) };
}

/** A computed column in a line of describe_schema. */
export const generationText = (generation: { storage: GenerationStorage; formula?: string }): string =>
  generation.formula === undefined ? `computed (${generation.storage}; its expression cannot be shown here)` : `computed: ${generation.formula} (${generation.storage})`;

// ---- the expression as SQL ----------------------------------------------

// Printed SQL, and whether it is an operator expression, which an operand puts in parentheses.
type Printed = { text: string; operator: boolean };

class Unprintable extends Error {}

const atom = (text: string): Printed => ({ text, operator: false });
const operation = (text: string): Printed => ({ text, operator: true });
const operand = (printed: Printed): string => (printed.operator ? `(${printed.text})` : printed.text);
const ident = (name: string): string => (/^[a-z_][a-z0-9_$]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);
const literal = (text: string): string => `'${text.replace(/'/g, "''")}'`;
const castTo = (printed: Printed, type: string): Printed => atom(`${operand(printed)}::${type}`);

/**
 * A computed column's expression as SQL, from the form create_field sends or the Postgres syntax tree the backend
 * keeps: both print the same text for the same expression, so a planner can compare what it asked for with what
 * was stored. Undefined when a part has a shape neither form gives. The text is shown, never run.
 */
export function generationFormula(expression: unknown): string | undefined {
  try {
    return print(expression).text;
  } catch (err) {
    if (err instanceof Unprintable) return undefined;
    throw err;
  }
}

function print(node: unknown): Printed {
  if (typeof node === 'string') return atom(literal(node));
  if (typeof node === 'number' || typeof node === 'boolean') return atom(String(node));
  if (!isObject(node)) throw new Unprintable();
  const keys = Object.keys(node);
  // The backend's `{ expression: <syntax tree> }`.
  if (keys.length === 1 && keys[0] === 'expression') return print(node.expression);
  if (keys.length === 1 && Object.hasOwn(SYNTAX, keys[0]) && isObject(node[keys[0]])) return SYNTAX[keys[0]](node[keys[0]] as Node);
  return printForm(node);
}

// The backend's FieldGeneration form.
function printForm(node: Node): Printed {
  let printed: Printed;
  const cast = isObject(node.cast) ? node.cast : undefined;
  if (typeof node.column === 'string') printed = atom(ident(node.column));
  else if (Object.hasOwn(node, 'value')) printed = valueText(node.value, cast);
  else if (typeof node.operator === 'string') {
    printed = operatorForm(node.operator, node);
  } else if (typeof node.function === 'string') {
    const args = node.args === undefined ? [] : Array.isArray(node.args) ? node.args : [node.args];
    printed = atom(`${unqualified([...(typeof node.schema === 'string' ? [node.schema] : []), node.function])}(${args.map((arg) => print(arg).text).join(', ')})`);
  } else if (Object.hasOwn(node, 'case')) {
    const items = Array.isArray(node.case) ? node.case : [node.case];
    printed = caseText(
      undefined,
      items.map((item) => (isObject(item) ? [print(item.when), print(item.then)] : unprintable())),
      Object.hasOwn(node, 'else') ? print(node.else) : undefined,
    );
  } else if (Array.isArray(node.array)) printed = arrayText(node.array.map(print));
  else if (Object.hasOwn(node, 'subscript')) printed = elementText(node.of, `[${print(node.subscript).text}]`);
  else if (Object.hasOwn(node, 'of') && cast) printed = print(node.of);
  else throw new Unprintable();
  return cast ? castTo(printed, castType(cast)) : printed;
}

// An operator of the form, with a word operator written as the syntax tree the backend builds for it reads.
function operatorForm(operator: string, node: Node): Printed {
  const { left, right } = node;
  if (operator === 'AND' || operator === 'OR') return joined(` ${operator} `, [...sameOperator(operator, left), ...sameOperator(operator, right)]);
  if (operator.endsWith('IN')) return Array.isArray(right) ? inText(print(left), operator, right.map(print)) : unprintable();
  if (operator.endsWith('BETWEEN')) return Array.isArray(right) ? betweenText(print(left), operator, right.map(print)) : unprintable();
  return applied(operator, Object.hasOwn(node, 'left') ? print(left) : undefined, print(right));
}

// a AND b AND c is one node of three conditions, however the form nests it.
const sameOperator = (operator: string, node: unknown): Printed[] =>
  isObject(node) && node.operator === operator && node.cast === undefined ? [...sameOperator(operator, node.left), ...sameOperator(operator, node.right)] : [print(node)];

function unprintable(): never {
  throw new Unprintable();
}

function valueText(value: unknown, cast: Node | undefined): Printed {
  if (value === null || value === undefined) return atom('NULL');
  // The backend keeps an object, or a list cast to a type that is not an array, as its JSON text.
  if (isObject(value) || (Array.isArray(value) && cast && cast.array_dimensions === undefined)) return atom(literal(jsonbText(value)));
  if (Array.isArray(value)) return atom(`ARRAY[${value.map((item) => valueText(item, undefined).text).join(', ')}]`);
  return print(value);
}

/** JSON as Postgres prints jsonb: a space after each colon and comma, the keys of an object shortest first. */
function jsonbText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonbText).join(', ')}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
    return `{${keys.map((key) => `${JSON.stringify(key)}: ${jsonbText(value[key])}`).join(', ')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const castType = (cast: Node): string => {
  const args = Array.isArray(cast.args) && cast.args.length ? `(${cast.args.map(String).join(', ')})` : '';
  const dims = typeof cast.array_dimensions === 'number' ? '[]'.repeat(cast.array_dimensions) : '';
  return `${unqualified([...(typeof cast.schema === 'string' ? [cast.schema] : []), String(cast.name)])}${args}${dims}`;
};

const applied = (operator: string, left: Printed | undefined, right: Printed): Printed =>
  operation(left ? `${operand(left)} ${operator} ${operand(right)}` : `${operator} ${operand(right)}`);

const joined = (joiner: string, parts: Printed[]): Printed => operation(parts.map(operand).join(joiner));
const inText = (left: Printed, operator: string, items: Printed[]): Printed => operation(`${operand(left)} ${operator} (${items.map((item) => item.text).join(', ')})`);
const betweenText = (left: Printed, operator: string, bounds: Printed[]): Printed =>
  bounds.length === 2 ? operation(`${operand(left)} ${operator} ${operand(bounds[0])} AND ${operand(bounds[1])}`) : unprintable();
const arrayText = (items: Printed[]): Printed => atom(`ARRAY[${items.map((item) => item.text).join(', ')}]`);

// An element or a part of a value: SQL takes it from a field as it is, and from anything else in parentheses.
function elementText(of: unknown, part: string): Printed {
  const field = isObject(of) && (Object.hasOwn(of, 'ColumnRef') || (typeof of.column === 'string' && of.cast === undefined));
  return atom(field ? `${print(of).text}${part}` : `(${print(of).text})${part}`);
}

// The parser names a built-in type, and a function with syntax of its own, with its schema, pg_catalog; the form does not.
const unqualified = (names: string[]): string => (names.length > 1 && names[0] === 'pg_catalog' ? names.slice(1) : names).map(ident).join('.');

function caseText(arg: Printed | undefined, whens: Array<[Printed, Printed]>, otherwise: Printed | undefined): Printed {
  if (whens.length === 0) throw new Unprintable();
  const parts = whens.map(([when, then]) => `WHEN ${when.text} THEN ${then.text}`);
  return atom(`CASE ${arg ? `${arg.text} ` : ''}${parts.join(' ')}${otherwise ? ` ELSE ${otherwise.text}` : ''} END`);
}

// A node's list: a plain array, or a `{ List: { items } }` wrapper.
function itemsOf(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  if (isObject(value) && isObject(value.List) && Array.isArray(value.List.items)) return value.List.items;
  throw new Unprintable();
}

function stringOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (isObject(value)) {
    const inner = isObject(value.String) ? value.String : value;
    if (typeof inner.sval === 'string') return inner.sval;
    if (typeof inner.str === 'string') return inner.str;
  }
  throw new Unprintable();
}

// An A_Const: the builder's plain values, or the parser's wrapped ones (`{ ival: {} }` is 0).
function constText(node: Node): string {
  if (node.isnull === true) return 'NULL';
  const inner = (key: string): unknown => (isObject(node[key]) ? (node[key] as Node)[key] : node[key]);
  if (Object.hasOwn(node, 'ival')) {
    const ival = inner('ival') ?? 0;
    if (typeof ival === 'number') return String(ival);
  } else if (Object.hasOwn(node, 'fval')) {
    const fval = inner('fval');
    if (typeof fval === 'number' || typeof fval === 'string') return String(fval);
  } else if (Object.hasOwn(node, 'sval')) {
    const sval = inner('sval');
    if (typeof sval === 'string') return literal(sval);
  } else if (Object.hasOwn(node, 'boolval')) {
    const boolval = inner('boolval') ?? false;
    if (typeof boolval === 'boolean') return String(boolval);
  }
  throw new Unprintable();
}

function typeNameText(value: unknown): string {
  const node = isObject(value) && isObject(value.TypeName) ? value.TypeName : value;
  if (!isObject(node) || node.setof === true || node.pct_type === true) throw new Unprintable();
  const names = itemsOf(node.names).map(stringOf);
  if (names.length === 0) throw new Unprintable();
  const mods = itemsOf(node.typmods).map((mod) => (isObject(mod) && isObject(mod.A_Const) ? constText(mod.A_Const) : stringOf(mod)));
  const dims = itemsOf(node.arrayBounds).length;
  return `${unqualified(names)}${mods.length ? `(${mods.join(', ')})` : ''}${'[]'.repeat(dims)}`;
}

function aExpr(node: Node): Printed {
  const names = itemsOf(node.name).map(stringOf);
  if (names.length === 0) throw new Unprintable();
  const operator = names.length > 1 ? `OPERATOR(${names.join('.')})` : names[0];
  const left = node.lexpr === undefined || node.lexpr === null ? undefined : print(node.lexpr);
  const kind = node.kind ?? 'AEXPR_OP';
  if (kind === 'AEXPR_OP') return applied(operator, left, print(node.rexpr));
  if (!left) throw new Unprintable();
  if (kind === 'AEXPR_DISTINCT') return operation(`${operand(left)} IS DISTINCT FROM ${operand(print(node.rexpr))}`);
  if (kind === 'AEXPR_NOT_DISTINCT') return operation(`${operand(left)} IS NOT DISTINCT FROM ${operand(print(node.rexpr))}`);
  if (kind === 'AEXPR_IN') return inText(left, operator === '<>' ? 'NOT IN' : 'IN', itemsOf(node.rexpr).map(print));
  if (kind === 'AEXPR_BETWEEN' || kind === 'AEXPR_NOT_BETWEEN') return betweenText(left, operator, itemsOf(node.rexpr).map(print));
  if (kind === 'AEXPR_LIKE') return applied(operator === '!~~' ? 'NOT LIKE' : 'LIKE', left, print(node.rexpr));
  if (kind === 'AEXPR_ILIKE') return applied(operator === '!~~*' ? 'NOT ILIKE' : 'ILIKE', left, print(node.rexpr));
  if (kind === 'AEXPR_NULLIF') return atom(`nullif(${left.text}, ${print(node.rexpr).text})`);
  if (kind === 'AEXPR_OP_ANY' || kind === 'AEXPR_OP_ALL') return operation(`${operand(left)} ${operator} ${kind === 'AEXPR_OP_ANY' ? 'ANY' : 'ALL'} (${print(node.rexpr).text})`);
  throw new Unprintable();
}

function funcCall(node: Node): Printed {
  if (node.over != null || node.agg_filter != null || node.agg_order != null || node.agg_distinct === true || node.agg_within_group === true) throw new Unprintable();
  const names = itemsOf(node.funcname).map(stringOf);
  if (names.length === 0) throw new Unprintable();
  const args = node.agg_star === true ? '*' : itemsOf(node.args).map((arg) => print(arg).text).join(', ');
  return atom(`${unqualified(names)}(${args})`);
}

function boolExpr(node: Node): Printed {
  const args = itemsOf(node.args).map(print);
  if (node.boolop === 'NOT_EXPR' && args.length === 1) return operation(`NOT ${operand(args[0])}`);
  const joiner = node.boolop === 'AND_EXPR' ? ' AND ' : node.boolop === 'OR_EXPR' ? ' OR ' : unprintable();
  if (args.length < 2) throw new Unprintable();
  return joined(joiner, args);
}

// x[1], or x[1:3] with either bound left out.
function indirection(node: Node): Printed {
  const parts = itemsOf(node.indirection);
  if (parts.length === 0) throw new Unprintable();
  const bound = (value: unknown): string => (value == null ? '' : print(value).text);
  const text = parts.map((part) => {
    const index = isObject(part) && isObject(part.A_Indices) ? part.A_Indices : unprintable();
    return index.is_slice === true ? `[${bound(index.lidx)}:${bound(index.uidx)}]` : `[${print(index.uidx).text}]`;
  });
  return elementText(node.arg, text.join(''));
}

const BOOLEAN_TESTS: Record<string, string> = {
  IS_TRUE: 'IS true',
  IS_NOT_TRUE: 'IS NOT true',
  IS_FALSE: 'IS false',
  IS_NOT_FALSE: 'IS NOT false',
  IS_UNKNOWN: 'IS UNKNOWN',
  IS_NOT_UNKNOWN: 'IS NOT UNKNOWN',
};

// The Postgres syntax tree nodes the backend builds a computed column's expression from, and the ones the parser
// gives for the same SQL.
const SYNTAX: Record<string, (node: Node) => Printed> = {
  ColumnRef: (node) => atom(itemsOf(node.fields).map((field) => ident(stringOf(field))).join('.')),
  A_Const: (node) => atom(constText(node)),
  A_Expr: aExpr,
  FuncCall: funcCall,
  TypeCast: (node) => castTo(print(node.arg), typeNameText(node.typeName)),
  CaseExpr: (node) =>
    caseText(
      node.arg == null ? undefined : print(node.arg),
      itemsOf(node.args).map((item) => {
        const when = isObject(item) && isObject(item.CaseWhen) ? item.CaseWhen : unprintable();
        return [print(when.expr), print(when.result)];
      }),
      node.defresult == null ? undefined : print(node.defresult),
    ),
  BoolExpr: boolExpr,
  NullTest: (node) => operation(`${operand(print(node.arg))} ${node.nulltesttype === 'IS_NOT_NULL' ? 'IS NOT NULL' : node.nulltesttype === 'IS_NULL' ? 'IS NULL' : unprintable()}`),
  CoalesceExpr: (node) => atom(`coalesce(${itemsOf(node.args).map((arg) => print(arg).text).join(', ')})`),
  MinMaxExpr: (node) => atom(`${node.op === 'IS_LEAST' ? 'least' : node.op === 'IS_GREATEST' ? 'greatest' : unprintable()}(${itemsOf(node.args).map((arg) => print(arg).text).join(', ')})`),
  BooleanTest: (node) => operation(`${operand(print(node.arg))} ${BOOLEAN_TESTS[String(node.booltesttype)] ?? unprintable()}`),
  A_ArrayExpr: (node) => arrayText(itemsOf(node.elements).map(print)),
  A_Indirection: indirection,
};

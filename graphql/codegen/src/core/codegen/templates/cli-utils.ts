/**
 * CLI utility functions for type coercion and input handling
 *
 * This is the RUNTIME code that gets copied to generated output.
 * Provides helpers for CLI commands: type coercion (string CLI args -> proper
 * GraphQL types), field filtering (strip extra minimist fields),
 * mutation input parsing, and select field parsing.
 *
 * NOTE: This file is read at codegen time and written to output.
 * Any changes here will affect all generated CLI utils.
 */

import objectPath from 'nested-obj';

export type FieldType =
  | 'string'
  | 'boolean'
  | 'int'
  | 'bigint'
  | 'float'
  | 'json'
  | 'uuid'
  | 'enum';

export interface FieldSchema {
  [fieldName: string]: FieldType;
}

/**
 * Coerce CLI string arguments to their proper GraphQL types based on a field schema.
 * CLI args always arrive as strings from minimist, but GraphQL expects
 * Boolean, Int, Float, JSON, etc.
 */
export function coerceAnswers(
  answers: Record<string, unknown>,
  schema: FieldSchema,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...answers };

  for (const [key, value] of Object.entries(result)) {
    const fieldType = schema[key];
    if (!fieldType || value === undefined || value === null) continue;

    const strValue = String(value);

    // Empty (or blank) strings become undefined for non-string types
    if (strValue.trim() === '' && fieldType !== 'string') {
      result[key] = undefined;
      continue;
    }

    switch (fieldType) {
      case 'boolean':
        if (typeof value === 'boolean') break;
        {
          const lowered = strValue.toLowerCase();
          if (['true', '1', 'yes'].includes(lowered)) result[key] = true;
          else if (['false', '0', 'no'].includes(lowered)) result[key] = false;
          else throw new Error(`--${key} must be true or false`);
        }
        break;
      case 'int':
        if (typeof value === 'number') break;
        {
          const parsed = Number(strValue);
          if (!Number.isInteger(parsed)) throw new Error(`--${key} must be an integer`);
          result[key] = parsed;
        }
        break;
      case 'float':
        if (typeof value === 'number') break;
        {
          const parsed = Number(strValue);
          if (!Number.isFinite(parsed)) throw new Error(`--${key} must be a number`);
          result[key] = parsed;
        }
        break;
      case 'bigint':
        // BigInt / BigFloat travel as strings: a JS number cannot hold them exactly
        result[key] = strValue;
        break;
      case 'json':
        if (typeof value === 'object') break;
        result[key] = parseJsonFlag(key, strValue);
        break;
      case 'uuid':
        // Empty UUIDs become undefined
        if (strValue === '') {
          result[key] = undefined;
        }
        break;
      case 'enum':
        // Enums stay as strings but empty ones become undefined
        if (strValue === '') {
          result[key] = undefined;
        }
        break;
      default:
        // String type: empty strings also become undefined to avoid
        // sending empty strings for optional fields
        if (strValue === '') {
          result[key] = undefined;
        }
        break;
    }
  }

  return result;
}

/**
 * Parse a JSON flag value, failing loudly when it is not valid JSON so a
 * mistyped argument is never silently dropped or sent as text.
 */
export function parseJsonFlag(name: string, value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`--${name} must be valid JSON`);
  }
}

/**
 * Coerce nested CLI answers using a schema keyed by dot-notation paths
 * (e.g. { 'input.metadata': 'json', 'input.amount': 'bigint' }).
 * Used by custom operation commands, whose arguments are nested input objects.
 */
export function coerceNestedAnswers(
  answers: Record<string, unknown>,
  schema: FieldSchema,
): Record<string, unknown> {
  for (const [path, fieldType] of Object.entries(schema)) {
    const value = objectPath.get(answers, path);
    if (value === undefined || value === null) continue;
    const coerced = coerceAnswers({ [path]: value }, { [path]: fieldType })[path];
    if (coerced === undefined) {
      // an empty flag (`--input.x=`) means "not provided": drop it
      const parts = path.split('.');
      const parent = parts.length > 1 ? objectPath.get(answers, parts.slice(0, -1).join('.')) : answers;
      delete (parent as Record<string, unknown>)[parts[parts.length - 1]];
    } else {
      objectPath.set(answers, path, coerced);
    }
  }
  return answers;
}

/**
 * Throw when an ORM result reports failure, so the command exits non-zero
 * instead of printing `ok: false` and reporting success to the shell.
 */
export function ensureOk<T>(result: T): T {
  const failed = result as { ok?: boolean; errors?: { message?: string }[] } | null;
  if (failed && typeof failed === 'object' && failed.ok === false) {
    const messages = (failed.errors ?? [])
      .map((e) => e?.message)
      .filter((m): m is string => !!m);
    throw new Error(messages.length > 0 ? messages.join('\n') : 'Request failed');
  }
  return result;
}

/**
 * True when minimist's number parsing would lose what was typed: an integer
 * past Number.MAX_SAFE_INTEGER, a decimal with more than 15 significant
 * digits (in any notation), or digits with leading zeros ('012345', a code).
 * Values a JS number holds exactly ('10', '0.30', '1e2') are not lossy.
 */
function isLossyNumber(value: string): boolean {
  const match = /^[-+]?(\d*)(?:\.(\d*))?(?:e[-+]?\d+)?$/i.exec(value);
  if (!match || !/\d/.test(match[1] + (match[2] ?? ''))) return false;
  const [, whole, fraction = ''] = match;
  if (/^0\d/.test(whole)) return true;
  const digits = (whole + fraction).replace(/^0+/, '').replace(/0+$/, '');
  if (digits.length > 15) return true;
  return !Number.isSafeInteger(Number(value)) && Number.isInteger(Number(value));
}

/**
 * Names of flags whose value minimist would round by parsing it as a number
 * (integers past Number.MAX_SAFE_INTEGER, decimals too long for a double,
 * leading zeros).
 * Pass the result as minimist's `string` option so the exact text survives;
 * each command then coerces it by its own field schema.
 */
export function lossyNumericFlags(args: string[]): string[] {
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') break;
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    const value = eq === -1 ? args[i + 1] : arg.slice(eq + 1);
    if (!name || value === undefined) continue;
    if (isLossyNumber(value)) flags.add(name);
  }
  return [...flags];
}

/**
 * Strip undefined values and filter to only schema-defined keys.
 * This removes extra fields injected by minimist (like _, tty, etc.)
 * and any fields that were coerced to undefined.
 */
export function stripUndefined(
  obj: Record<string, unknown>,
  schema?: FieldSchema,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const allowedKeys = schema ? new Set(Object.keys(schema)) : null;

  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    if (allowedKeys && !allowedKeys.has(key)) continue;
    result[key] = value;
  }

  return result;
}

/**
 * Parse mutation input from CLI.
 * Custom mutation commands receive an `input` field as a JSON string
 * from the CLI prompt. This parses it into a proper object.
 */
export function parseMutationInput(
  answers: Record<string, unknown>,
): Record<string, unknown> {
  if (typeof answers.input === 'string') {
    try {
      const parsed = JSON.parse(answers.input);
      return { ...answers, input: parsed };
    } catch {
      return answers;
    }
  }
  return answers;
}

/**
 * Reconstruct nested objects from dot-notation CLI answers.
 * When INPUT_OBJECT args are flattened to dot-notation questions
 * (e.g. `--input.email foo --input.password bar`), this function
 * rebuilds the nested structure expected by the ORM:
 *
 *   { 'input.email': 'foo', 'input.password': 'bar' }
 *   → { input: { email: 'foo', password: 'bar' } }
 *
 * Non-dotted keys are passed through unchanged.
 * Uses `nested-obj` for safe nested property setting.
 */
export function unflattenDotNotation(
  answers: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(answers)) {
    if (key.includes('.')) {
      objectPath.set(result, key, value);
    } else {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Build a select object from a comma-separated list of dot-notation paths.
 * Uses `nested-obj` to parse paths like 'clientMutationId,result.accessToken,result.userId'
 * into the nested structure expected by the ORM:
 *
 *   { clientMutationId: true, result: { select: { accessToken: true, userId: true } } }
 *
 * Paths without dots set the key to `true` (scalar select).
 * Paths with dots create nested `{ select: { ... } }` wrappers, matching the
 * ORM's expected structure for OBJECT sub-fields (e.g. `SignUpPayloadSelect.result`).
 *
 * @param paths - Comma-separated dot-notation field paths (e.g. 'clientMutationId,result.accessToken')
 * @returns The nested select object for the ORM
 */
/**
 * Parse a CLI flag as an integer.
 * Handles minimist delivering numbers or strings depending on the input.
 * Returns undefined when the flag is missing or not a valid number.
 */
export function parseIntFlag(
  argv: Record<string, unknown>,
  name: string,
): number | undefined {
  const val = argv[name];
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const n = parseInt(val, 10);
    return isNaN(n) ? undefined : n;
  }
  return undefined;
}

/**
 * Parse a CLI flag as a string.
 * Returns undefined when the flag is missing or not a string.
 */
export function parseStringFlag(
  argv: Record<string, unknown>,
  name: string,
): string | undefined {
  const val = argv[name];
  return typeof val === 'string' ? val : undefined;
}

/**
 * Parse --orderBy flag as a comma-separated list of enum values.
 * e.g. --orderBy NAME_ASC,CREATED_AT_DESC → ['NAME_ASC', 'CREATED_AT_DESC']
 */
export function parseOrderByFlag(
  argv: Record<string, unknown>,
): string[] | undefined {
  const val = argv.orderBy;
  return typeof val === 'string' ? val.split(',') : undefined;
}

/**
 * Parse --select flag into a select object, falling back to a default.
 * e.g. --select id,name → { id: true, name: true }
 */
export function parseSelectFlag(
  argv: Record<string, unknown>,
  defaultSelect: Record<string, unknown>,
): Record<string, unknown> {
  const raw = argv.select;
  return typeof raw === 'string'
    ? buildSelectFromPaths(raw)
    : defaultSelect;
}

/**
 * Build the full findManyArgs object from CLI argv.
 * Parses all pagination, filtering, ordering, and field selection flags
 * in one call.  Accepts an optional `extraWhere` to merge with dot-notation
 * --where flags (used by the search handler to inject search clauses).
 *
 * @example
 *   const findManyArgs = parseFindManyArgs(argv, { id: true, name: true });
 *   const result = await client.user.findMany(findManyArgs).execute();
 */
export function parseFindManyArgs<T = Record<string, unknown>>(
  argv: Record<string, unknown>,
  defaultSelect: Record<string, unknown>,
  extraWhere?: Record<string, unknown>,
): T {
  const limit = parseIntFlag(argv, 'limit');
  const last = parseIntFlag(argv, 'last');
  const offset = parseIntFlag(argv, 'offset');
  const after = parseStringFlag(argv, 'after');
  const before = parseStringFlag(argv, 'before');
  const select = parseSelectFlag(argv, defaultSelect);
  const parsed = unflattenDotNotation(argv);
  const where = parsed.where ?? extraWhere
    ? { ...(extraWhere ?? {}), ...((parsed.where as Record<string, unknown>) ?? {}) }
    : undefined;
  const orderBy = parseOrderByFlag(argv);

  return {
    select,
    ...(limit !== undefined ? { first: limit } : {}),
    ...(after !== undefined ? { after } : {}),
    ...(last !== undefined ? { last } : {}),
    ...(before !== undefined ? { before } : {}),
    ...(offset !== undefined ? { offset } : {}),
    ...(where !== undefined ? { where } : {}),
    ...(orderBy !== undefined ? { orderBy } : {}),
  } as unknown as T;
}

/**
 * Build findFirst args from CLI argv.
 * Like parseFindManyArgs but without pagination flags (no limit/offset/after/before/last)
 * — findFirst returns the first matching record. Supports select, where, and orderBy.
 */
export function parseFindFirstArgs<T = Record<string, unknown>>(
  argv: Record<string, unknown>,
  defaultSelect: Record<string, unknown>,
): T {
  const select = parseSelectFlag(argv, defaultSelect);
  const parsed = unflattenDotNotation(argv);
  const where = parsed.where;
  const orderBy = parseOrderByFlag(argv);

  return {
    select,
    ...(where !== undefined ? { where } : {}),
    ...(orderBy !== undefined ? { orderBy } : {}),
  } as unknown as T;
}

export function buildSelectFromPaths(
  paths: string,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const trimmedPaths = paths
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  for (const path of trimmedPaths) {
    if (!path.includes('.')) {
      // Simple scalar field: clientMutationId -> { clientMutationId: true }
      result[path] = true;
    } else {
      // Nested path: result.accessToken -> { result: { select: { accessToken: true } } }
      // Convert dot-notation to ORM's { select: { ... } } nesting pattern
      const parts = path.split('.');
      let current = result;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (i === parts.length - 1) {
          // Leaf node: set to true
          objectPath.set(current, part, true);
        } else {
          // Intermediate node: ensure { select: { ... } } wrapper exists
          if (!current[part] || typeof current[part] !== 'object') {
            current[part] = { select: {} };
          }
          const wrapper = current[part] as Record<string, unknown>;
          if (!wrapper.select || typeof wrapper.select !== 'object') {
            wrapper.select = {};
          }
          current = wrapper.select as Record<string, unknown>;
        }
      }
    }
  }

  return result;
}

import { readFileSync } from 'fs';
import type { Inquirerer, Question, Validation } from 'inquirerer';
import { resolve as resolvePath } from 'path';
import { z } from 'zod';

import {
  CliError,
  type CliErrorInit,
  type CommandErrorCode,
  ExitCode,
  type FollowUpOptions,
  type InputSchema,
  isCliError,
  type JSONSchema,
  type JSONSchemaType,
  type NextStep,
  type NextWord,
  type StepOptions
} from './types';

type ScalarKind =
  | { kind: 'boolean' }
  | { kind: 'scalar'; type: 'string' | 'number' | 'integer' }
  | { kind: 'enum'; values: readonly unknown[] };

/** An item of a list that is no scalar: JSON text or @path, or, when the item takes text, a word that is not JSON. */
type JsonItemKind = { kind: 'json'; text: boolean };

/** One word of several scalar types: JSON of one of the types is that value, and any other word is text. */
export type ScalarsKind = { kind: 'scalars'; types: JSONSchemaType[] };

/**
 * How a property is read from argv: a boolean switch, one scalar, one value of several scalar types, a repeatable
 * item, or JSON text / @path.
 */
export type FlagKind = ScalarKind | ScalarsKind | { kind: 'list'; item: ScalarKind | JsonItemKind } | { kind: 'json' };

export type FlagScope = 'layer' | 'global' | 'input';

export interface FlagDef {
  property: string;
  /** Canonical kebab-case spelling, without the leading dashes. */
  flag: string;
  /** The property's JSON Schema, as the layer shows it. */
  schema: JSONSchema;
  /** The property's own zod schema, which checks one value of it. */
  check: z.ZodType;
  kind: FlagKind;
  scope: FlagScope;
  required: boolean;
}

export interface FlagTable {
  flags: FlagDef[];
  /** Every accepted spelling (kebab, snake, camel and the property name) to its flag. */
  lookup: Map<string, FlagDef>;
  /** The short forms of the layer's own flags (`-h`, `-y`) to their flag; each takes no value. */
  shorts: Map<string, FlagDef>;
  /** Names that are no spelling of a flag but mean it, in kebab-case, to that flag: for "did you mean" only. */
  suggestions: Map<string, FlagDef>;
}

/** `index` is the argv element of the flag; `valueIndex` is the element that holds its value (the same one for --x=v). */
export type Token =
  | { kind: 'flag'; def: FlagDef; value: string | boolean | undefined; index: number; valueIndex?: number }
  | { kind: 'unknown'; flag: string; index: number }
  | { kind: 'positional'; value: string; index: number; afterSwitch?: FlagDef }
  | { kind: 'separator'; index: number };

type RawValue = string | boolean | undefined;

/**
 * zod leaves the examples of a schema that transforms out of its input schema, as they may be values of its output;
 * an example the schema takes as input is one, so it is kept. The examples come first, so a reader that sees only the
 * start of a long schema has one.
 */
const inputExamplesFirst: NonNullable<z.core.ToJSONSchemaParams['override']> = ({ zodSchema, jsonSchema }) => {
  const registered = z.globalRegistry.get(zodSchema)?.examples;
  const examples = jsonSchema.examples ?? (Array.isArray(registered) && registered.every((example) => z.safeParse(zodSchema, example).success) ? registered : undefined);
  if (examples === undefined) return;
  const rest = Object.fromEntries(Object.entries(jsonSchema).filter(([key]) => key !== 'examples'));
  for (const key of Object.keys(jsonSchema)) delete jsonSchema[key];
  Object.assign(jsonSchema, { examples }, rest);
};

/** The JSON Schema of a zod schema, as the layer reads and prints it. */
export function jsonSchemaOf(schema: z.ZodType, io: 'input' | 'output'): JSONSchema {
  const json = z.toJSONSchema(schema, { io, unrepresentable: 'any', ...(io === 'input' ? { override: inputExamplesFirst } : {}) }) as JSONSchema;
  delete json.$schema;
  return json;
}

export const LAYER_INPUT = z.object({
  json: z.boolean().optional().describe('Print one JSON document, and never prompt (same as --format json)'),
  format: z.enum(['text', 'json']).optional().describe('Default: text'),
  fields: z.string().optional().describe('Keep only these paths of data, for example id,owner.name'),
  input: z.string().optional().describe('The whole input: JSON, @file.json, or - for stdin'),
  dry_run: z.boolean().optional().describe('Show the plan; change nothing'),
  yes: z.boolean().optional().meta({ description: 'Approve the plan without a prompt', 'x-short': 'y' }),
  approve: z.string().optional().describe('Apply only the plan with this id, from --dry-run or exit 3'),
  no_input: z.boolean().optional().describe('Never prompt'),
  tty: z.boolean().optional().describe('--tty=false (or --no-tty): never prompt'),
  color: z.boolean().optional().describe('--color=false (or --no-color): prompts without styles'),
  schema: z.boolean().optional().describe("Print the command's JSON Schema"),
  llms: z.boolean().optional().describe('Print the command index for agents (with --json, the manifest)'),
  cwd: z.string().optional().meta({ description: 'Run as if in this directory', 'x-carry': true }),
  version: z.boolean().optional().describe('Print the version'),
  help: z.boolean().optional().meta({ description: 'Show help', 'x-short': 'h' })
});

export const LAYER_FLAGS: JSONSchema = jsonSchemaOf(LAYER_INPUT, 'input');

/** The names people and agents reach for that mean a flag of the layer, for "did you mean" only. */
export const LAYER_SUGGEST_FOR: Record<string, string[]> = {
  yes: ['force', 'confirm', 'f', 'assume-yes', 'yes-all'],
  dry_run: ['dry', 'preview', 'plan'],
  format: ['output', 'o'],
  no_input: ['non-interactive', 'no-prompt'],
  cwd: ['dir', 'directory', 'C'],
  fields: ['select', 'columns'],
  approve: ['plan-id', 'approval', 'approve-id']
};

export interface LayerFlags {
  /** Set only by --json or --format: the format is text otherwise, whatever the terminals are. */
  format?: 'text' | 'json';
  fields?: string[];
  input?: string;
  dryRun: boolean;
  yes: boolean;
  approve?: string;
  noInput: boolean;
  tty: boolean;
  /** Set only by --color or --no-color. */
  color?: boolean;
  schema: boolean;
  llms: boolean;
  cwd?: string;
  version: boolean;
  help: boolean;
}

const builtByLayer = new WeakSet<object>();

/** An error the layer wrote itself, as opposed to one a command threw. */
export function layerError(init: CliErrorInit<CommandErrorCode>): CliError<CommandErrorCode> {
  const error = new CliError(init);
  builtByLayer.add(error);
  return error;
}

/** The person stopped the command: Ctrl-C or the end of the input at a prompt, or a no to a plan. Exit 130. */
export const canceled = (): CliError<CommandErrorCode> => layerError({ code: 'cancelled', message: 'Canceled. Nothing changed.', exitCode: ExitCode.interrupted });

export const isLayerError = (error: unknown): error is CliError<CommandErrorCode> =>
  typeof error === 'object' && error !== null && builtByLayer.has(error);

export function usageError(code: CommandErrorCode, message: string, extra: Omit<CliErrorInit, 'code' | 'message' | 'exitCode'> = {}): CliError<CommandErrorCode> {
  return layerError({ code, message, exitCode: ExitCode.usage, ...extra });
}

function invalidInput(message: string, hint: string, flag: string | undefined, extra: Record<string, unknown> = {}): CliError {
  return usageError('invalid-input', message, { hint, details: { ...(flag ? { flag } : {}), ...extra } });
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The value of an own key only, so that `constructor`, `toString` and `__proto__` read as absent. */
export function own<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}

export function orList(items: string[], conjunction = 'or'): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`;
}

function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

export function kebabCase(name: string): string {
  return words(name).join('-');
}

function spellings(property: string): string[] {
  const parts = words(property);
  const camel = parts[0] + parts.slice(1).map((part) => part[0].toUpperCase() + part.slice(1)).join('');
  return [...new Set([parts.join('-'), parts.join('_'), camel, property])];
}

function primaryType(schema: JSONSchema): JSONSchemaType | undefined {
  return Array.isArray(schema.type) ? schema.type.find((type) => type !== 'null') : schema.type;
}

function scalarKind(schema: JSONSchema): ScalarKind | undefined {
  if (schema.enum) return { kind: 'enum', values: schema.enum };
  const type = primaryType(schema);
  switch (type) {
  case 'boolean':
    return { kind: 'boolean' };
  case 'string':
  case 'number':
  case 'integer':
    return { kind: 'scalar', type };
  default:
    return undefined;
  }
}

/** The scalar branch of `anyOf`/`oneOf` that holds one scalar schema and `null`. */
function nullableScalar(schema: JSONSchema): ScalarKind | undefined {
  const branches = schema.anyOf ?? schema.oneOf;
  if (!branches || branches.length !== 2) return undefined;
  const others = branches.filter((branch) => branch.type !== 'null');
  return others.length === 1 ? scalarKind(others[0]) : undefined;
}

/** The JSON types a schema takes, through its union branches; undefined when a branch names none (it takes anything). */
function typesOf(schema: JSONSchema): JSONSchemaType[] | undefined {
  const branches = schema.anyOf ?? schema.oneOf;
  if (branches) {
    const types = branches.map(typesOf);
    return types.some((type) => type === undefined) ? undefined : types.flat();
  }
  if (schema.type === undefined) return undefined;
  return Array.isArray(schema.type) ? schema.type : [schema.type];
}

/**
 * An item that is an object, or an object or text, reads as one JSON item per flag. An item that may be an array, or
 * anything, cannot: a JSON array given to the flag would be ambiguous, so its list reads as one JSON value.
 */
function jsonItem(schema: JSONSchema): JsonItemKind | undefined {
  const types = typesOf(schema);
  if (!types?.includes('object') || types.includes('array')) return undefined;
  return { kind: 'json', text: types.includes('string') };
}

const SCALAR_TYPES: ReadonlySet<JSONSchemaType> = new Set(['string', 'number', 'integer', 'boolean', 'null']);

/** A union of two or more scalar types, with null or without. */
function scalarsKind(schema: JSONSchema): ScalarsKind | undefined {
  const types = typesOf(schema);
  if (schema.enum || !types?.every((type) => SCALAR_TYPES.has(type))) return undefined;
  const unique = [...new Set(types)];
  return unique.filter((type) => type !== 'null').length > 1 ? { kind: 'scalars', types: unique } : undefined;
}

/** The JSON type of a parsed value, as a schema of `types` names it. */
function jsonTypeOf(value: unknown, types: readonly JSONSchemaType[]): JSONSchemaType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) && !types.includes('number') ? 'integer' : 'number';
  return typeof value as JSONSchemaType;
}

/** A word of a flag of several scalar types: JSON of one of its types is that value, any other word is text. */
export function readScalars(types: readonly JSONSchemaType[], word: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(word);
  } catch {
    return word;
  }
  return types.includes(jsonTypeOf(parsed, types)) ? parsed : word;
}

/** A nullable scalar reads as the scalar; any schema with no usable type reads as JSON text or @path. */
export function flagKind(schema: JSONSchema): FlagKind {
  // Before scalarKind: zod 4.6 writes a union of plain types as one type array, which scalarKind reads as its first type.
  const scalar = scalarsKind(schema) ?? scalarKind(schema) ?? nullableScalar(schema);
  if (scalar) return scalar;
  const item = primaryType(schema) === 'array' && schema.items ? scalarKind(schema.items) ?? jsonItem(schema.items) : undefined;
  return item ? { kind: 'list', item } : { kind: 'json' };
}

/** A word of an item that takes text is JSON when it opens like JSON text that is no plain word. */
const opensJson = (word: string): boolean => /^\s*[[{"]/.test(word);

const SCOPE_NAMES: Record<FlagScope, string> = {
  layer: 'a flag the command layer owns',
  global: 'a global flag of the CLI',
  input: 'an input property'
};

/** One source of flags: a zod object and its JSON Schema as the layer shows it, and the names that only mean its flags. */
export interface FlagSource {
  scope: FlagScope;
  schema?: InputSchema;
  json?: JSONSchema;
  suggestFor?: Record<string, string[]>;
}

/** The path of the first node under `schema` marked x-secret, or undefined. */
function secretMark(schema: JSONSchema | undefined, path: string): string | undefined {
  if (!isPlainObject(schema)) return undefined;
  if (schema['x-secret'] !== undefined) return path;
  const additional = typeof schema.additionalProperties === 'object' ? schema.additionalProperties : undefined;
  const branches = [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])];
  const slots = Array.isArray(schema.prefixItems) ? (schema.prefixItems as JSONSchema[]) : [];
  const children: Array<[string, JSONSchema | undefined]> = [
    ...Object.entries(schema.properties ?? {}).map(([key, child]): [string, JSONSchema] => [`${path}.${key}`, child]),
    ...slots.map((slot, index): [string, JSONSchema] => [`${path}[${index}]`, slot]),
    [`${path}[]`, schema.items],
    [`${path}.*`, additional],
    ...branches.map((branch): [string, JSONSchema] => [path, branch])
  ];
  for (const [childPath, child] of children) {
    const found = secretMark(child, childPath);
    if (found) return found;
  }
  return undefined;
}

/** Throws a plain Error on a definition mistake: these are bugs in the CLI, not in the user's argv. */
export function buildFlagTable(owner: string, sources: FlagSource[]): FlagTable {
  const flags: FlagDef[] = [];
  const lookup = new Map<string, FlagDef>();
  const shorts = new Map<string, FlagDef>();
  const suggestions = new Map<string, FlagDef>();
  for (const { scope, schema, json } of sources) {
    if (!schema) continue;
    if (primaryType(json) !== 'object') {
      throw new Error(`${owner}: the ${scope} schema must be a zod object, because each of its properties becomes a flag.`);
    }
    const required = new Set(json.required ?? []);
    for (const [property, propertySchema] of Object.entries(json.properties ?? {})) {
      if (words(property).length === 0) {
        throw new Error(`${owner}: the property "${property}" has no letters or digits to spell a flag with. Rename it.`);
      }
      const marked = secretMark(propertySchema, property);
      if (marked) {
        throw new Error(
          `${owner}: "${marked}" is marked x-secret, but a secret is never a flag or an --input value: argv shows in the process list and in the shell history. ` +
            'Read the secret from stdin behind a boolean flag marked x-delivery, as --password-stdin does, and remove the x-secret mark.'
        );
      }
      const def: FlagDef = {
        property,
        flag: kebabCase(property),
        schema: propertySchema,
        check: schema.shape[property] as z.ZodType,
        kind: flagKind(propertySchema),
        scope,
        required: required.has(property)
      };
      for (const spelling of spellings(property)) {
        const taken = lookup.get(spelling);
        if (taken) {
          throw new Error(
            `${owner}: --${spelling} is a spelling of both "${taken.property}" (${SCOPE_NAMES[taken.scope]}) ` +
              `and "${property}" (${SCOPE_NAMES[scope]}). Rename one of them.`
          );
        }
        lookup.set(spelling, def);
      }
      const short = propertySchema['x-short'];
      if (short !== undefined) {
        if (scope !== 'layer') {
          throw new Error(
            `${owner}: the property "${property}" declares the short form -${short}, but short forms belong to the command layer ` +
              '(-h for --help, -y for --yes), so a command or a CLI global cannot declare one. Remove its x-short.'
          );
        }
        shorts.set(`-${short}`, def);
      }
      flags.push(def);
    }
    const referencedSecret = Object.values((json.$defs ?? {}) as Record<string, JSONSchema>).some((definition) => secretMark(definition, 'definition'));
    if (referencedSecret) throw new Error(`${owner}: a schema definition is marked x-secret; read secrets from stdin instead.`);
  }
  // Every flag is known before any name that only means one, so no such name can hide a flag.
  for (const { scope, suggestFor = {} } of sources) {
    for (const [property, names] of Object.entries(suggestFor)) {
      const def = flags.find((flag) => flag.scope === scope && flag.property === property);
      if (!def) throw new Error(`${owner}: the suggestions name "${property}", but the ${scope} schema has no such property. Name a property of it.`);
      for (const name of names) {
        const spelled = kebabCase(name) || name;
        // The layer's names give way to a command's own flag of that name.
        if (scope === 'layer' && (lookup.has(spelled) || suggestions.has(spelled))) continue;
        if (flagNamed(spelled, { flags, lookup, shorts, suggestions })) {
          throw new Error(`${owner}: --${spelled} is suggested for --${def.flag}, but it is already a flag. Remove it from the suggestions.`);
        }
        const taken = suggestions.get(spelled);
        if (taken && taken !== def) throw new Error(`${owner}: --${spelled} is suggested for both --${taken.flag} and --${def.flag}. Keep it for one of them.`);
        suggestions.set(spelled, def);
      }
    }
  }
  return { flags, lookup, shorts, suggestions };
}

const NEGATIVE_NUMBER = /^-\d/;

/** The flag a name (without dashes) spells: an exact spelling, or `no-` plus a boolean flag. */
function flagNamed(name: string, table: FlagTable): { def: FlagDef; negated: boolean } | undefined {
  const def = table.lookup.get(name);
  if (def) return { def, negated: false };
  const negated = name.startsWith('no-') ? table.lookup.get(name.slice(3)) : undefined;
  return negated?.kind.kind === 'boolean' ? { def: negated, negated: true } : undefined;
}

/** `breaks`: the indexes of words that did not follow the word before them in the typed argv (a command word sat between). */
export function tokenize(argv: readonly string[], table: FlagTable, breaks: ReadonlySet<number> = new Set()): Token[] {
  const tokens: Token[] = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--') {
      tokens.push({ kind: 'separator', index });
      for (let rest = index + 1; rest < argv.length; rest++) {
        tokens.push({ kind: 'positional', value: argv[rest], index: rest });
      }
      break;
    }
    const short = table.shorts.get(arg);
    if (short) {
      tokens.push({ kind: 'flag', def: short, value: true, index });
      continue;
    }
    if (!arg.startsWith('--')) {
      const isFlag = arg.length > 1 && arg.startsWith('-') && !NEGATIVE_NUMBER.test(arg);
      tokens.push(isFlag ? { kind: 'unknown', flag: arg, index } : { kind: 'positional', value: arg, index });
      continue;
    }
    const equals = arg.indexOf('=');
    const name = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
    const inline = equals === -1 ? undefined : arg.slice(equals + 1);
    const def = table.lookup.get(name);
    // A word the command name stood before belongs to the command, so no flag before the name takes it as its value.
    const next = breaks.has(index + 1) ? undefined : argv[index + 1];
    const inlineIndex = inline === undefined ? undefined : index;
    if (def?.kind.kind === 'boolean') {
      // A boolean takes a value only inline (`--yes=false`), so `--dry-run false` keeps `false` as a positional.
      tokens.push({ kind: 'flag', def, value: inline ?? true, index, valueIndex: inlineIndex });
      if (inline === undefined && next !== undefined && !next.startsWith('-')) {
        tokens.push({ kind: 'positional', value: next, index: index + 1, afterSwitch: def });
        index++;
      }
    } else if (def) {
      if (inline === undefined && next !== undefined && !next.startsWith('--')) {
        tokens.push({ kind: 'flag', def, value: next, index, valueIndex: index + 1 });
        index++;
      } else {
        tokens.push({ kind: 'flag', def, value: inline, index, valueIndex: inlineIndex });
      }
    } else {
      const negated = inline === undefined ? flagNamed(name, table) : undefined;
      tokens.push(negated ? { kind: 'flag', def: negated.def, value: false, index } : { kind: 'unknown', flag: `--${name}`, index });
    }
  }
  return tokens;
}

/** The format asked for by --json or --format, read leniently so that a usage error can still be printed in it. */
export function requestedFormat(tokens: Token[]): 'text' | 'json' | undefined {
  let format: 'text' | 'json' | undefined;
  for (const token of tokens) {
    if (token.kind !== 'flag' || token.def.scope !== 'layer') continue;
    if (token.def.property === 'json' && (token.value === true || token.value === 'true')) return 'json';
    if (token.def.property === 'format' && (token.value === 'text' || token.value === 'json')) format = token.value;
  }
  return format;
}

const DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const INTEGER_LITERAL = /^-?\d+$/;

function coerceScalar(def: FlagDef, kind: ScalarKind, raw: string, label: string): unknown {
  switch (kind.kind) {
  case 'boolean':
    if (raw === 'true' || raw === 'false') return raw === 'true';
    throw invalidInput(`${label} takes only true or false.`, `Pass ${label} alone for true, or --no-${def.flag} for false.`, label);
  case 'enum': {
    const index = kind.values.findIndex((value) => String(value) === raw);
    if (index !== -1) return kind.values[index];
    const near = closest(raw, kind.values.map(String));
    throw invalidInput(
      `${label} must be one of ${kind.values.map(String).join(', ')}.`,
      near.length ? `Did you mean ${orList(near.map((value) => `"${value}"`))}?` : 'Pass one of the listed values.',
      label
    );
  }
  case 'scalar': {
    if (kind.type === 'string') return raw;
    const value = Number(raw);
    const expected = kind.type === 'integer' ? 'an integer' : 'a number';
    if (!DECIMAL.test(raw) || !Number.isFinite(value) || (kind.type === 'integer' && !Number.isInteger(value))) {
      throw invalidInput(`${label} must be ${expected} in decimal notation.`, `Pass ${label} as ${expected}, for example 42.`, label);
    }
    // Past 2^53 an integer silently changes value, so it is refused rather than rounded.
    if ((kind.type === 'integer' || INTEGER_LITERAL.test(raw)) && !Number.isSafeInteger(value)) {
      throw invalidInput(
        `${label} is outside the safe integer range of ±${Number.MAX_SAFE_INTEGER}.`,
        'Pass a smaller value, or pass it as a string if the schema takes one.',
        label
      );
    }
    return value;
  }
  }
}

function readJsonText(raw: string, label: string, cwd: string): string {
  if (!raw.startsWith('@')) return raw;
  const file = resolvePath(cwd, raw.slice(1));
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code ?? (error as Error).message;
    throw invalidInput(`${label} could not read ${file} (${reason}).`, `Check the path. A relative path is resolved from ${cwd}.`, label);
  }
}

/** `item` is the index of a list item that the text is one of, which the error names. */
function parseJson(text: string, label: string, item?: number): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    // The engine's message can quote the input at length, so only the position is kept.
    const position = /position (\d+)/.exec((error as Error).message)?.[1];
    const where = position ? ` (the error is at character ${position})` : '';
    if (item !== undefined) {
      throw invalidInput(`${label} is not valid: at [${item}], it is not JSON${where}.`, `Pass one JSON value per ${label}, or a file with ${label} @file.json.`, label);
    }
    throw invalidInput(`${label} is not valid JSON${where}.`, `Pass JSON, or a file with ${label} @file.json. Text needs JSON quotes: ${label} '"text"'.`, label);
  }
}

/** Turns every raw value given for one flag into a value of its JSON type; zod checks it later. `label` names the flag. */
export function coerceFlag(def: FlagDef, raws: RawValue[], label: string, cwd: string): unknown {
  const { kind } = def;
  // The same value given twice leaves nothing to choose, as when a step that keeps --json gets --json again.
  if (kind.kind !== 'list' && raws.some((raw) => raw !== raws[0])) {
    throw invalidInput(`${label} was given ${raws.length} times, but it takes one value.`, `Pass ${label} once.`, label);
  }
  if (kind.kind === 'boolean') {
    const [raw] = raws;
    return typeof raw === 'boolean' ? raw : coerceScalar(def, kind, raw, label);
  }
  if (raws.some((raw) => typeof raw !== 'string')) {
    throw invalidInput(`${label} needs a value.`, `Pass it as ${label} <value> or ${label}=<value>.`, label);
  }
  const values = raws as string[];
  switch (kind.kind) {
  case 'scalar':
  case 'enum':
    return coerceScalar(def, kind, values[0], label);
  case 'list': {
    const { item } = kind;
    const items: unknown[] = [];
    for (const given of values) {
      const raw = item.kind === 'json' ? readJsonText(given, label, cwd) : given;
      if (raw.trimStart().startsWith('[')) {
        const parsed = parseJson(raw, label);
        if (!Array.isArray(parsed)) throw invalidInput(`${label} is not valid: a JSON value of it must be an array.`, `Pass ${label} once per item, or one JSON array.`, label);
        items.push(...parsed);
      } else if (item.kind !== 'json') {
        items.push(coerceScalar(def, item, raw, label));
      } else {
        items.push(item.text && !opensJson(raw) ? raw : parseJson(raw, label, items.length));
      }
    }
    return items;
  }
  case 'scalars':
    return readScalars(kind.types, values[0]);
  case 'json':
    return parseJson(readJsonText(values[0], label, cwd), label);
  }
}

/** `lenient` skips a flag whose value does not read, for a passthrough command that owns its arguments. */
export function readScope(tokens: Token[], scope: FlagScope, cwd: string, lenient = false): Record<string, unknown> {
  const grouped = new Map<FlagDef, RawValue[]>();
  for (const token of tokens) {
    if (token.kind !== 'flag' || token.def.scope !== scope) continue;
    grouped.set(token.def, [...(grouped.get(token.def) ?? []), token.value]);
  }
  const values: Record<string, unknown> = {};
  for (const [def, raws] of grouped) {
    try {
      values[def.property] = coerceFlag(def, raws, `--${def.flag}`, cwd);
    } catch (error) {
      if (!lenient || !isCliError(error)) throw error;
    }
  }
  return values;
}

export function readLayerFlags(tokens: Token[], cwd: string, lenient = false): LayerFlags {
  const values = readScope(tokens, 'layer', cwd, lenient);
  return {
    format: values.json === true ? 'json' : (values.format as 'text' | 'json' | undefined),
    fields: typeof values.fields === 'string'
      ? values.fields.split(',').map((field) => field.trim()).filter(Boolean)
      : undefined,
    input: values.input as string | undefined,
    dryRun: values.dry_run === true,
    yes: values.yes === true,
    approve: values.approve as string | undefined,
    noInput: values.no_input === true,
    tty: values.tty !== false,
    color: values.color as boolean | undefined,
    schema: values.schema === true,
    llms: values.llms === true,
    cwd: values.cwd as string | undefined,
    version: values.version === true,
    help: values.help === true
  };
}

/** Whether the schema takes `null`: a "null" type, a null const or enum member, a union branch that does, or no type. */
function acceptsNull(schema: JSONSchema | undefined): boolean {
  if (!isPlainObject(schema)) return true;
  if (schema.const !== undefined) return schema.const === null;
  if (schema.enum) return schema.enum.includes(null);
  const branches = schema.anyOf ?? schema.oneOf;
  if (branches) return branches.some(acceptsNull);
  if (schema.allOf) return schema.allOf.every(acceptsNull);
  if (schema.type === undefined) return true;
  return Array.isArray(schema.type) ? schema.type.includes('null') : schema.type === 'null';
}

/**
 * The one null rule of the layer: a null means "not given" for an optional key whose schema does not take null.
 * Hosts with strict function calling and template-built input send every optional key, as null when it is not
 * given. A required key, or one whose schema takes null, keeps its null, and zod judges it.
 */
const isAbsentNull = (value: unknown, schema: JSONSchema | undefined, required: boolean): boolean =>
  value === null && !required && schema !== undefined && !acceptsNull(schema);

/** `schema` and the schemas of its union branches (anyOf, oneOf, allOf), nested ones included. */
function branchesOf(schema: JSONSchema): JSONSchema[] {
  const branches = [schema.anyOf, schema.oneOf, schema.allOf].flatMap((list) => (Array.isArray(list) ? list.filter(isPlainObject) : []));
  return [schema, ...branches.flatMap(branchesOf)];
}

/**
 * `value` with each null that means "not given" removed, in nested objects and list items. The schema that applies
 * is looked up the same way for both: in the schema and in its union branches. A key's null stays when any branch
 * that applies requires the key or takes null.
 */
function withoutAbsentNulls(value: unknown, schema: JSONSchema | undefined): unknown {
  if (!isPlainObject(schema)) return value;
  if (Array.isArray(value)) {
    const items = branchesOf(schema).flatMap((branch) => isPlainObject(branch.items) ? [branch.items] : []);
    const itemSchema = items.length > 1 ? { anyOf: items } : items[0];
    return itemSchema ? value.map((item) => withoutAbsentNulls(item, itemSchema)) : value;
  }
  if (!isPlainObject(value)) return value;
  // A branch whose constant keys (a discriminator) disagree with the value is not the one that applies.
  const record = value;
  const branches = branchesOf(schema).filter((branch) =>
    Object.entries(branch.properties ?? {}).every(([key, child]) => !isPlainObject(child) || !('const' in child) || !(key in record) || record[key] === child.const)
  );
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]): Array<[string, unknown]> => {
    const declaring = branches.flatMap((branch) => {
      const additional = typeof branch.additionalProperties === 'object' ? branch.additionalProperties : undefined;
      const child = own(branch.properties, key) ?? additional;
      return child ? [{ child, required: (branch.required ?? []).includes(key) }] : [];
    });
    const absent = declaring.length > 0 && declaring.every(({ child, required }) => isAbsentNull(item, child, required));
    return absent ? [] : [[key, withoutAbsentNulls(item, declaring[0]?.child)]];
  }));
}

const pathText = (path: readonly PropertyKey[]): string =>
  path.reduce<string>((text, key) => (typeof key === 'number' ? `${text}[${key}]` : text ? `${text}.${String(key)}` : String(key)), '');

/** The JSON Schema at `path` under `schema`, through properties, items and additionalProperties. */
function schemaAt(schema: JSONSchema | undefined, path: readonly PropertyKey[]): JSONSchema | undefined {
  let node = schema;
  for (const key of path) {
    if (!isPlainObject(node)) return undefined;
    const additional = typeof node.additionalProperties === 'object' ? node.additionalProperties : undefined;
    node = typeof key === 'number' ? node.items : own(node.properties, String(key)) ?? additional;
  }
  return node;
}

function valueAt(value: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>((at, key) => (isPlainObject(at) || Array.isArray(at) ? (at as Record<PropertyKey, unknown>)[key] : undefined), value);
}

/** At most this many allowed keys are listed in a hint; a longer list is left to --schema. */
const MAX_LISTED_KEYS = 10;

function keyHint(key: string, allowed: string[], at: string): string | undefined {
  const near = closest(key, allowed);
  const parts = near.length ? [`Did you mean ${orList(near.map((name) => `"${name}"`))}?`] : [];
  if (allowed.length && allowed.length <= MAX_LISTED_KEYS) parts.push(`The keys allowed ${at ? `at ${at}` : 'here'} are ${allowed.join(', ')}.`);
  return parts.length ? parts.join(' ') : undefined;
}

/** What is wrong with a value, and, when the layer can tell, what to pass in its place. */
interface Problem {
  /** Where under the value it names, as text. */
  at: string;
  message: string;
  hint?: string;
}

/**
 * A zod issue in words: where (`display` writes a path as the reader names it), what, and the nearest allowed key or
 * enum value when one is close. It never quotes the value.
 */
function problemOf(issue: z.core.$ZodIssue, value: unknown, schema: JSONSchema, display: (path: readonly PropertyKey[]) => string): Problem {
  const node = schemaAt(schema, issue.path);
  const at = display(issue.path);
  switch (issue.code) {
  case 'unrecognized_keys': {
    const [key] = issue.keys;
    return { at, message: `the key "${key}" is not allowed`, hint: keyHint(key, Object.keys(node?.properties ?? {}), at) };
  }
  case 'invalid_type':
    if (valueAt(value, issue.path) === undefined) {
      return { at: display(issue.path.slice(0, -1)), message: `the required key "${String(issue.path[issue.path.length - 1])}" is missing` };
    }
    return { at, message: `expected ${issue.expected}` };
  case 'invalid_value': {
    const given = valueAt(value, issue.path);
    const near = typeof given === 'string' ? closest(given, issue.values.filter((member): member is string => typeof member === 'string')) : [];
    return {
      at,
      message: `expected one of ${issue.values.map((member) => JSON.stringify(member)).join(', ')}`,
      hint: near.length ? `Did you mean ${orList(near.map((member) => `"${member}"`))}?` : undefined
    };
  }
  case 'invalid_union': {
    // The branch whose type fits the value is the one that applies, and its first issue says what is wrong.
    const mistyped = (branch: z.core.$ZodIssue[]) => branch.every((nested) => nested.code === 'invalid_type' && nested.path.length === 0);
    const fitting = issue.errors.filter((branch) => branch.length && !mistyped(branch));
    if (fitting.length === 1) {
      const [nested] = fitting[0];
      return problemOf({ ...nested, path: [...issue.path, ...nested.path] } as z.core.$ZodIssue, value, schema, display);
    }
    const expected = [...new Set(issue.errors.filter(mistyped).flatMap((branch) => branch.map((nested) => (nested as z.core.$ZodIssueInvalidType).expected)))];
    return { at, message: expected.length ? `expected ${orList(expected)}` : 'it fits none of the shapes it may take' };
  }
  default:
    return { at, message: issue.message.replace(/\.$/, '').replace(/^\w/, (first) => first.toLowerCase()) };
  }
}

/** Where a value of the input came from, as an error names it: `--input`, a flag, or an argument. */
export type InputLabels = Map<string, string>;

/** How a failed parse names the input it read. */
export interface InputCheck {
  /** The input as a whole, for a rule across its properties: the command's usage. */
  whole: string;
  /** Whether --input gave the input, so that it is the flag of a rule across properties. */
  fromInput: boolean;
  schemaHint: string;
  /** Properties a step leaves for the person to fill, so their issues and the rules across properties wait. */
  pending?: ReadonlySet<string>;
}

/**
 * The input after the one null rule, parsed by the command's zod schema. A failure is `invalid-input`: it names the
 * flag (or --input, or the argument) of the first bad value and where in it, or the whole input for a rule across
 * properties, lists every issue in `details.issues`, and never quotes a value. When every issue waits on a pending
 * property, the input comes back unparsed.
 */
export function parseInput(schema: InputSchema, json: JSONSchema, values: Record<string, unknown>, labels: InputLabels, check: InputCheck): Record<string, unknown> {
  const given = withoutAbsentNulls(values, json) as Record<string, unknown>;
  const parsed = schema.safeParse(given);
  if (parsed.success) return parsed.data;
  const pending = check.pending ?? new Set<string>();
  const issues = parsed.error.issues.flatMap((issue) => {
    const property = typeof issue.path[0] === 'string' ? issue.path[0] : undefined;
    if (pending.size && (property === undefined || pending.has(property))) return [];
    const label = property === undefined ? (check.fromInput ? '--input' : undefined) : labels.get(property) ?? `--${kebabCase(property)}`;
    // A value given in --input is named from the top of the input, one given in a flag from the top of the flag.
    const display = label === '--input' ? pathText : (path: readonly PropertyKey[]) => pathText(path.slice(1));
    const { at, message, hint } = problemOf(issue, given, json, display);
    return [{ subject: property === undefined ? `"${check.whole}"` : label, label, at, message, hint }];
  });
  if (!issues.length) return given;
  const [first] = issues;
  throw invalidInput(
    `${first.subject} is not valid: ${first.at ? `at ${first.at}, ` : ''}${first.message}.`,
    first.hint ?? check.schemaHint,
    first.label,
    { issues: issues.map(({ label, at, message }) => ({ ...(label ? { flag: label } : {}), ...(at ? { path: at } : {}), message })) }
  );
}

/** The value of one flag, checked by its own zod schema; the error that names it, or undefined when it fits. */
function checkOne(def: FlagDef, value: unknown): string | undefined {
  const given = withoutAbsentNulls(value, def.schema);
  const parsed = def.check.safeParse(given);
  if (parsed.success) return undefined;
  const problem = problemOf(parsed.error.issues[0], given, def.schema, pathText);
  return `--${def.flag} is not valid: ${problem.at ? `at ${problem.at}, ` : ''}${problem.message}.`;
}

export interface InputRequest {
  table: FlagTable;
  positionals: readonly string[];
  tokens: Token[];
  /** The value of --input. */
  input?: string;
  cwd: string;
  /** What the input is for: its usage text, its command path, and the run's step builder. */
  scope: Scope;
  line: CommandLine;
  readStdin(): Promise<string>;
}

const readsStdin = (def: FlagDef, value: unknown): boolean => def.scope === 'input' && def.schema['x-delivery'] === true && (value === true || value === 'true');

/** stdin holds one payload, so --input - and a flag that reads its own value from stdin (x-delivery) cannot both have it. */
function sharedStdin(flag: string): CliError {
  return invalidInput(
    `--input - and ${flag} cannot both read stdin.`,
    `Pass the input inline or as a file (--input @file.json), and keep stdin for ${flag}.`,
    '--input',
    { flags: ['--input', flag] }
  );
}

async function readInputObject(request: InputRequest, labels: InputLabels): Promise<Record<string, unknown>> {
  const label = '--input';
  const schemaHint = `Run "${request.scope.usage} --schema" to see the input properties.`;
  const fromStdin = request.input === '-';
  if (fromStdin) {
    const reader = request.tokens.find((token): token is Extract<Token, { kind: 'flag' }> => token.kind === 'flag' && readsStdin(token.def, token.value));
    if (reader) throw sharedStdin(`--${reader.def.flag}`);
  }
  const text = fromStdin ? await request.readStdin() : readJsonText(request.input, label, request.cwd);
  if (fromStdin && text.trim() === '') {
    throw invalidInput('--input - read nothing from stdin.', 'Pipe a JSON object into the command, or pass the JSON inline with --input \'{...}\'.', label);
  }
  const parsed = parseJson(text, label);
  if (!isPlainObject(parsed)) {
    throw invalidInput('--input must be a JSON object.', `Pass an object whose keys are the input properties. ${schemaHint}`, label);
  }
  const inputProperties = request.table.flags.filter((def) => def.scope === 'input').map((def) => def.property);
  const values: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(parsed)) {
    const def = request.table.lookup.get(key);
    if (!def || def.scope !== 'input') {
      const suggestions = closest(key, inputProperties).map((property) => `"${property}"`);
      throw invalidInput(`--input has the unknown key "${key}".`, suggestions.length ? `Did you mean ${orList(suggestions)}?` : schemaHint, label);
    }
    if (Object.hasOwn(values, def.property)) {
      throw invalidInput(`--input sets "${def.property}" twice, with two spellings of the key.`, 'Keep one of the keys.', label);
    }
    if (fromStdin && readsStdin(def, raw)) throw sharedStdin(`--${def.flag}`);
    values[def.property] = raw;
    labels.set(def.property, label);
  }
  return values;
}

/** The flag of the argument at `index`: its positional's, or the last one's when that one is a list, which takes the rest. */
export function positionalAt(names: readonly string[], table: FlagTable, index: number): FlagDef | undefined {
  if (index < names.length) return table.lookup.get(names[index]);
  const last = names.length ? table.lookup.get(names[names.length - 1]) : undefined;
  return last?.kind.kind === 'list' ? last : undefined;
}

/**
 * Merges --input, positionals and flags (in rising priority) into the raw input, with the label of each value, and
 * the required flags still missing. Schema defaults are zod's to fill, when it parses the input.
 */
export async function readInput(request: InputRequest): Promise<{ values: Record<string, unknown>; labels: InputLabels; missing: FlagDef[] }> {
  const { table, tokens, cwd, positionals: names } = request;
  const labels: InputLabels = new Map();
  const values = request.input === undefined ? {} : await readInputObject(request, labels);
  const given = readScope(tokens, 'input', cwd);
  for (const property of Object.keys(given)) labels.set(property, `--${table.lookup.get(property).flag}`);
  const positionals = tokens.filter((token): token is Extract<Token, { kind: 'positional' }> => token.kind === 'positional');
  const extraAt = positionals.findIndex((_token, index) => !positionalAt(names, table, index));
  if (extraAt !== -1) {
    const takes = names.length === 0 ? 'no arguments' : `${names.length} argument${names.length === 1 ? '' : 's'} (${names.join(', ')})`;
    const { usage, path, step } = request.scope;
    const message = `"${usage}" takes ${takes}, so argument ${extraAt + 1} is one too many.`;
    const repeated = request.line.repeated(positionals.slice(extraAt), 'Run it with the flag before each value');
    if (repeated) {
      throw usageError('unexpected-argument', message, {
        hint: `${repeated.flag} takes one value each time, so the words after its value were read as arguments. Give each value its own ${repeated.flag}.`,
        next: [repeated.step],
        details: { argument: extraAt + 1, flag: repeated.flag }
      });
    }
    const { afterSwitch } = positionals[extraAt];
    const switchHint = afterSwitch ? `--${afterSwitch.flag} takes a value only inline, as --${afterSwitch.flag}=false, so the word after it is read as an argument. ` : '';
    throw usageError('unexpected-argument', message, {
      hint: `${switchHint}Pass other values as flags. Run "${usage} --help" to list them.`,
      next: [step([...path, '--help'], 'List the arguments and flags')],
      details: { argument: extraAt + 1, ...(afterSwitch ? { flag: `--${afterSwitch.flag}` } : {}) }
    });
  }
  const raws = new Map<FlagDef, string[]>();
  positionals.forEach((token, index) => {
    const def = positionalAt(names, table, index);
    raws.set(def, [...(raws.get(def) ?? []), token.value]);
  });
  for (const [def, values] of raws) {
    if (Object.hasOwn(given, def.property)) {
      throw invalidInput(`"${def.property}" was given twice: as argument ${names.indexOf(def.property) + 1} and as --${def.flag}.`, 'Give it once.', `--${def.flag}`);
    }
    given[def.property] = coerceFlag(def, values, `<${def.flag}>`, cwd);
    labels.set(def.property, `<${def.flag}>`);
  }
  Object.assign(values, given);
  const missing = table.flags.filter((def) => def.scope === 'input' && def.required && own(values, def.property) === undefined);
  return { values, labels, missing };
}

/** The control characters but a line break and a tab: C0, DEL and C1. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/** Text with each control character shown escaped (`\x1b`), so text from a server or from argv cannot drive the terminal. */
export const visibleText = (text: string): string => text.replace(CONTROL, (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`);

const SHELL_SAFE = /^[\w@%+=:,./-]+$/;

// A leading = is quoted too: zsh (the macOS default shell) expands `=name` to the path of a command `name`.
export const shellQuote = (word: string): string =>
  SHELL_SAFE.test(word) && !word.startsWith('=') ? word : `'${word.replace(/'/g, `'\\''`)}'`;

/** The CLI name and the words, each shell-quoted where needed, so that a POSIX shell reads every word as one. */
export const quoteCommand = (cliName: string, words: readonly string[]): string => [cliName, ...words].map(shellQuote).join(' ');

const wordText = (word: NextWord): string => (typeof word === 'string' ? word : `<${word.placeholder}>`);

/** A next step: `argv` is exact, `command` is quoted for POSIX shells, and a placeholder stays bare in both. */
export function nextStep(cliName: string, words: readonly NextWord[], why: string): NextStep {
  const argv = [cliName, ...words.map(wordText)];
  const command = [shellQuote(cliName), ...words.map((word) => (typeof word === 'string' ? shellQuote(word) : wordText(word)))].join(' ');
  const placeholders = [...new Set(words.filter((word) => typeof word !== 'string').map(wordText))];
  return placeholders.length ? { command, argv, placeholders, why } : { command, argv, why };
}

/** Builds a next step of one run: the CLI name, the run's carried flags but those named in `drop`, then `words`. */
export type StepBuilder = (words: readonly NextWord[], why: string, options?: StepOptions) => NextStep;

/** What a usage error or a hint is about: the text a person typed for it, its command path, and the run's steps. */
export interface Scope {
  usage: string;
  path: string[];
  step: StepBuilder;
}

const isCarried = (def: FlagDef): boolean => def.scope !== 'input' && def.schema['x-carry'] === true;

/**
 * The step builder of one run. It repeats each flag of the run marked x-carry right after the CLI name, in argv
 * order, as typed; a step leaves out the carried flags named in `drop`. `table` is the one the run was parsed with,
 * and `argvIndex` maps a token index back to argv.
 */
export function stepBuilder(
  cliName: string,
  argv: readonly string[],
  tokens: Token[],
  argvIndex: (tokenIndex: number) => number,
  table: FlagTable
): StepBuilder {
  const given = tokens.flatMap((token): Array<{ def: FlagDef; words: NextWord[] }> => {
    if (token.kind !== 'flag' || !isCarried(token.def)) return [];
    // A flag given without its value would take the next word of the step as its value.
    if (token.value === undefined) return [{ def: token.def, words: [flagName(token.def.property), { placeholder: token.def.flag }] }];
    const at = argvIndex(token.index);
    const valueAt = token.valueIndex === undefined ? undefined : argvIndex(token.valueIndex);
    if (valueAt === undefined || valueAt === at) return [{ def: token.def, words: [argv[at]] }];
    return [{ def: token.def, words: [argv[at], argv[valueAt]] }];
  });
  // A one-value flag given two values failed this run; repeating both would fail the step too, and keeping one
  // would choose for the person. The step names the flag once: with its value when every value is the same, else
  // with a placeholder for the value they choose.
  const values = (def: FlagDef): unknown[] => tokens.flatMap((token) => (token.kind === 'flag' && token.def === def ? [token.value] : []));
  const carried = given.flatMap((flag, index) => {
    if (flag.def.kind.kind === 'list') return [flag];
    if (given.findIndex((other) => other.def === flag.def) !== index) return [];
    const [first, ...rest] = values(flag.def);
    return [rest.every((value) => value === first) ? flag : { def: flag.def, words: [flagName(flag.def.property), { placeholder: flag.def.flag }] }];
  });
  return (words, why, { drop = [] } = {}) => {
    const dropped = new Set(drop.map((spelling) => {
      const named = flagNamed(spelling.replace(/^--/, ''), table);
      if (!named || !isCarried(named.def)) {
        throw new Error(`A next step cannot drop ${spelling}, because it is not a carried global flag of ${cliName}. Name a global flag marked x-carry, for example --cwd.`);
      }
      return named.def;
    }));
    return nextStep(cliName, [...carried.filter(({ def }) => !dropped.has(def)).flatMap((flag) => flag.words), ...words], why);
  };
}

export interface CommandLine {
  invocation: string;
  followUp(flags: NextWord[], options: FollowUpOptions): NextStep;
  /** Whether the token at this index was typed before the command path. */
  beforePath(tokenIndex: number): boolean;
  /** The command line with the words of these tokens taken from where they were typed and put after the command's own words. */
  moved(tokens: Token[], why: string): NextStep;
  /** The words of the flags `keep` picks, as typed, in argv order. */
  typed(keep: (def: FlagDef) => boolean): string[];
  /**
   * When the first of these positionals was typed right after the value of a list flag: that flag as typed, and the
   * command line with it typed again before that word and each positional typed right after it.
   */
  repeated(positionals: Token[], why: string): { flag: string; step: NextStep } | undefined;
}

/**
 * The command line as given, words shell-quoted where needed, plus next steps built from it. `tokens` come from the
 * argv without the command path, whose argv indexes are `path`; `argvIndex` maps a token index back to argv.
 */
export function commandLine(
  cliName: string,
  usage: string,
  argv: readonly string[],
  path: readonly number[],
  argvIndex: (tokenIndex: number) => number,
  tokens: Token[],
  table: FlagTable
): CommandLine {
  const words = [...argv];
  const flagWords: Array<{ def: FlagDef; at: number[] }> = [];
  let separator: number | undefined;
  for (const token of tokens) {
    if (token.kind === 'separator') {
      separator = argvIndex(token.index);
    } else if (token.kind === 'flag') {
      const at = argvIndex(token.index);
      const valueAt = token.valueIndex === undefined ? undefined : argvIndex(token.valueIndex);
      flagWords.push({ def: token.def, at: valueAt === undefined || valueAt === at ? [at] : [at, valueAt] });
    }
  }
  return {
    invocation: quoteCommand(cliName, words),
    beforePath: (tokenIndex) => argvIndex(tokenIndex) < path[0],
    moved(tokens, why) {
      const at = new Set(tokens.flatMap((token) => {
        if (token.kind === 'separator') return [];
        return token.kind === 'flag' && token.valueIndex !== undefined ? [token.index, token.valueIndex] : [token.index];
      }).map(argvIndex));
      const end = separator ?? words.length;
      const kept = words.flatMap((word, index) => (at.has(index) ? [] : [{ word, index }]));
      const out = [...kept.filter(({ index }) => index < end), ...words.filter((_word, index) => at.has(index)).map((word) => ({ word })), ...kept.filter(({ index }) => index >= end)];
      return nextStep(cliName, out.map(({ word }) => word), why);
    },
    typed: (keep) => flagWords.filter(({ def }) => keep(def)).flatMap(({ at }) => at.map((index) => words[index])),
    repeated(positionals, why) {
      const start = argvIndex(positionals[0].index);
      const list = flagWords.find(({ def, at }) => def.kind.kind === 'list' && at[at.length - 1] === start - 1);
      if (!list) return undefined;
      const flag = words[list.at[0]].split('=')[0];
      const run = new Set<number>();
      for (const token of positionals) {
        if (argvIndex(token.index) !== start + run.size) break;
        run.add(start + run.size);
      }
      return { flag, step: nextStep(cliName, words.flatMap((word, index) => (run.has(index) ? [flag, word] : [word])), why) };
    },
    followUp(flags, { why, drop = [], command: newPath }) {
      const dropped = new Set(drop.map((spelling) => {
        const named = flagNamed(spelling.replace(/^--/, ''), table);
        if (!named) throw new Error(`followUp cannot drop ${spelling}, because it is not a flag of "${usage}". Name a flag the command accepts.`);
        return named.def;
      }));
      const removed = new Set(flagWords.filter(({ def }) => dropped.has(def)).flatMap(({ at }) => at));
      const end = separator ?? words.length;
      const out: NextWord[] = [];
      for (let index = 0; index <= words.length; index++) {
        if (index === end) out.push(...flags);
        if (index === words.length || removed.has(index)) continue;
        if (path.includes(index)) {
          if (newPath === undefined) out.push(words[index]);
          else if (index === path[0]) out.push(...newPath.split(' '));
          continue;
        }
        out.push(words[index]);
      }
      // A - reads stdin, which this run used up, so the step's words ask for the input again and never hold it.
      const piped = words.some((word, index) => !removed.has(index) && (word === '-' || (index < end && /^--[^=]+=-$/.test(word))));
      return nextStep(cliName, out, piped ? `${why}, and pipe the same input to stdin again` : why);
    }
  };
}

/** The flag a person types for an input property, for example `--table-name` for `table_name`. */
export const flagName = (property: string): string => `--${kebabCase(property)}`;

const isPlaceholder = (value: unknown): value is { placeholder: string } =>
  isPlainObject(value) && Object.keys(value).length === 1 && typeof value.placeholder === 'string';

/** The one word that carries `value` for `def`, as a positional or after its flag; undefined when no word can. */
function valueWord(def: FlagDef, value: unknown): string | undefined {
  if (value === null && def.kind.kind !== 'json') return undefined;
  switch (def.kind.kind) {
  case 'boolean':
  case 'scalar':
  case 'enum':
    return String(value);
  case 'scalars':
    // Text that would read back as JSON of another type goes in JSON quotes.
    return typeof value === 'string' && readScalars(def.kind.types, value) !== value ? JSON.stringify(value) : String(value);
  case 'list':
  case 'json':
    return JSON.stringify(value);
  }
}

/** The word of one list item: a scalar as itself, a JSON item as JSON, and text as itself unless it would read as JSON or a file. */
function itemWord({ item }: Extract<FlagKind, { kind: 'list' }>, value: unknown): string {
  if (item.kind !== 'json') return String(value);
  return item.text && typeof value === 'string' && !opensJson(value) && !value.startsWith('@') ? value : JSON.stringify(value);
}

/** A word that the tokenizer reads as a positional, not as a flag. */
const standsAlone = (word: string): boolean => !(word.startsWith('-') && word !== '-' && !NEGATIVE_NUMBER.test(word));

/** A flag and its value; a value that starts with -- is written inline, or the tokenizer would read it as a flag. */
const flagWordsOf = (def: FlagDef, word: string): string[] =>
  word.startsWith('--') ? [`${flagName(def.property)}=${word}`] : [flagName(def.property), word];

/**
 * The words after a command path that make the parser read `input` back: positionals as bare words in their
 * declared order while each can stand alone, then flags in the order of `input`. A list is repeated flags unless an
 * item would read as JSON (or it is empty), and then one JSON word. A value that no flag can carry (null for a
 * scalar flag) goes into one --input word, which the parser reads before the flags. A `{ placeholder }` value
 * becomes a placeholder word. Throws for a key or a value the command's schema refuses.
 */
export function inputWords(positionals: readonly string[], table: FlagTable, input: Record<string, unknown>, usage: string): NextWord[] {
  const inputs = table.flags.filter((def) => def.scope === 'input');
  const entries: Array<[string, unknown]> = [];
  const defs = new Map<string, FlagDef>();
  for (const [key, raw] of Object.entries(input)) {
    if (raw === undefined) continue;
    const def = inputs.find((candidate) => candidate.property === key);
    if (!def) {
      throw new Error(`nextFor cannot pass "${key}" to "${usage}", because its input schema has no such property. Known properties: ${inputs.map((known) => known.property).join(', ') || 'none'}.`);
    }
    if (isPlaceholder(raw)) {
      defs.set(key, def);
      entries.push([key, raw]);
      continue;
    }
    if (isAbsentNull(raw, def.schema, def.required)) continue;
    const value = withoutAbsentNulls(raw, def.schema);
    const problem = checkOne(def, value);
    if (problem) throw new Error(`nextFor cannot pass the input to "${usage}": ${problem}`);
    defs.set(key, def);
    entries.push([key, value]);
  }

  const words: NextWord[] = [];
  const missing = inputs.filter((def) => def.required && !defs.has(def.property));
  if (missing.length) throw new Error(`nextFor cannot pass the input to "${usage}": missing ${missing.map((def) => flagName(def.property)).join(', ')}.`);
  const asPositional = new Set<string>();
  for (const name of positionals) {
    if (!defs.has(name)) break;
    const value = entries.find(([key]) => key === name)[1];
    const placeholder = isPlaceholder(value) ? value : undefined;
    const word = placeholder ? undefined : valueWord(defs.get(name), value);
    if (!placeholder && (word === undefined || !standsAlone(word))) break;
    words.push(placeholder ?? word);
    asPositional.add(name);
  }

  const inputOnly: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    if (asPositional.has(key)) continue;
    const def = defs.get(key);
    if (isPlaceholder(value)) {
      words.push(flagName(def.property), value);
    } else if (value === null && def.kind.kind !== 'json') {
      inputOnly[key] = value;
    } else if (def.kind.kind === 'boolean') {
      words.push(value ? flagName(def.property) : table.lookup.has(`no-${def.flag}`) ? `--${def.flag}=false` : `--no-${def.flag}`);
    } else if (def.kind.kind === 'list') {
      const items = (value as unknown[]).map((item) => itemWord(def.kind as Extract<FlagKind, { kind: 'list' }>, item));
      const repeated = items.length > 0 && items.every((item) => !item.trimStart().startsWith('['));
      words.push(...(repeated ? items.flatMap((item) => flagWordsOf(def, item)) : flagWordsOf(def, JSON.stringify(value))));
    } else {
      words.push(...flagWordsOf(def, valueWord(def, value)));
    }
  }
  if (Object.keys(inputOnly).length) words.push('--input', JSON.stringify(inputOnly));
  return words;
}

/** A prompt is named by its flag, as help and errors name it. */
function questionFor(def: FlagDef, cwd: string): Question {
  const base = { name: def.flag, message: def.schema.description ?? def.property, required: true };
  switch (def.kind.kind) {
  case 'enum':
    return { ...base, type: 'list', options: def.kind.values.map((value) => ({ name: String(value), value })) };
  case 'boolean':
    return { ...base, type: 'confirm' };
  default: {
    const validate = (answer: unknown): Validation => {
      if (answer === null || answer === undefined) return { success: true };
      try {
        const problem = checkOne(def, typeof answer === 'string' ? coerceFlag(def, [answer], `--${def.flag}`, cwd) : answer);
        return problem ? { success: false, reason: problem } : { success: true };
      } catch (error) {
        return { success: false, reason: (error as Error).message };
      }
    };
    return { ...base, type: 'text', validate };
  }
  }
}

/** Prompts for each missing value with a prompt built from its schema, and types the answers like flags. */
export async function askFor(missing: FlagDef[], prompter: Inquirerer, cwd: string): Promise<Record<string, unknown>> {
  const answers = await prompter.prompt<Record<string, unknown>>({}, missing.map((def) => questionFor(def, cwd)));
  const values: Record<string, unknown> = {};
  for (const def of missing) {
    const answer = own(answers, def.flag);
    values[def.property] = typeof answer === 'string' ? coerceFlag(def, [answer], `--${def.flag}`, cwd) : answer;
  }
  return values;
}

/**
 * The input flags a person may have meant when they typed `flag` (a layer or global flag): one edit from it, or
 * starting with it, as --field beside --fields and --schema-changes beside --schema.
 */
export const inputFlagsNear = (table: FlagTable, flag: string): string[] =>
  table.flags
    .filter((def) => def.scope === 'input' && (def.flag.startsWith(`${flag}-`) || editDistance(def.flag, flag) <= 1))
    .map((def) => `--${def.flag}`);

/** Optimal string alignment distance: inserts, deletes, substitutions, and swaps of two neighbouring characters. */
function editDistance(left: string, right: string): number {
  const rows = Array.from({ length: left.length + 1 }, (_, i) => Array.from({ length: right.length + 1 }, (__, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= left.length; i++) {
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[left.length][right.length];
}

/**
 * The edit distance from what was typed to a name, when it is at most one edit for every four characters typed, so
 * `foo` allows one edit and `permisive` two, and a word of two or three letters (`mc` for `mcp`) one. A name that only
 * means another (`ls` for `list`) is a guess already, so a short word gets no edit from it.
 */
function nearness(typed: string, name: string, meaning: boolean): number | undefined {
  const distance = editDistance(typed, name);
  const allowed = Math.max(meaning || typed.length < 2 ? 0 : 1, Math.floor((typed.length + 1) / 4));
  return distance <= allowed ? distance : undefined;
}

/** A name a suggestion can come from, the target it suggests, and how it ranks at an equal distance (lower first). */
export interface SuggestionSource<T> {
  name: string;
  target: T;
  /** The name only means the target: it is no spelling of it. */
  meaning?: boolean;
  rank?: readonly number[];
}

const byRank = (left: readonly number[] = [], right: readonly number[] = []): number => {
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const order = (left[index] ?? 0) - (right[index] ?? 0);
    if (order) return order;
  }
  return 0;
};

/**
 * The one rule for a suggestion (a command, a flag, a key, an enum value): the targets of the names nearest to what was
 * typed, only those at the least distance found, in rank order, at most three. `typed` may depend on the name, as a
 * command of two words is compared with the first two words typed.
 */
export function suggest<T>(typed: string | ((name: string) => string), sources: SuggestionSource<T>[]): T[] {
  const scored = sources.flatMap((source) => {
    const distance = nearness(typeof typed === 'string' ? typed : typed(source.name), source.name, source.meaning === true);
    return distance === undefined ? [] : [{ ...source, distance }];
  });
  const least = Math.min(...scored.map(({ distance }) => distance));
  const ranked = scored
    .filter(({ distance }) => distance === least)
    .sort((a, b) => byRank(a.rank, b.rank) || a.name.localeCompare(b.name));
  return [...new Set(ranked.map(({ target }) => target))].slice(0, 3);
}

export const closest = (input: string, candidates: string[]): string[] => suggest(input, candidates.map((name) => ({ name, target: name })));

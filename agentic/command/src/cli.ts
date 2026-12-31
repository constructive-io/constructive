import { alignColumns } from '@agentic-kit/harness';
import { Inquirerer, parseArgv } from 'inquirerer';
import { resolve as resolvePath } from 'path';
import { Readable, Writable } from 'stream';
import { isatty } from 'tty';
import yanse from 'yanse';
import { z } from 'zod';

import { runChange } from './approval';
import { buildManifest, commandHelp, commandSchema, groupHelp, llmsIndex, rootHelp, type Shown, topicPage } from './help';
import {
  askFor,
  buildFlagTable,
  canceled,
  coerceFlag,
  type CommandLine,
  commandLine,
  type FlagDef,
  type FlagTable,
  type InputCheck,
  inputFlagsNear,
  inputWords,
  isLayerError,
  isPlainObject,
  jsonSchemaOf,
  kebabCase,
  LAYER_FLAGS,
  LAYER_INPUT,
  LAYER_SUGGEST_FOR,
  layerError,
  type LayerFlags,
  orList,
  own,
  parseInput,
  readInput,
  readLayerFlags,
  readScope,
  requestedFormat,
  type Scope,
  type StepBuilder,
  stepBuilder,
  suggest,
  type Token,
  tokenize,
  usageError,
  visibleText
} from './input';
import {
  type ChangeCommand,
  type Cli,
  type CliConfig,
  CliError,
  type CliErrorInit,
  type CliIO,
  type CommandContext,
  type CommandDefinition,
  type CommandErrorCode,
  type CommandResult,
  type Effect,
  ExitCode,
  type HelpTopic,
  type InputSchema,
  isCliError,
  type JSONSchema,
  type NextStep,
  type PassthroughCommand,
  type ReadCommand
} from './types';

type Format = 'text' | 'json';

/** `path` holds the argv indexes of the words that named the group or command. */
type Resolution =
  | { kind: 'root' }
  | { kind: 'group'; group: string; path: Set<number> }
  | { kind: 'command'; command: CommandDefinition; path: Set<number> }
  | { kind: 'unknown'; words: string[] };

/** The kinds of command, by what the layer does before it hands over: nothing, the input, or the input and the approval. */
type Kind = 'read' | 'change' | 'immediate' | 'serve' | 'passthrough';

/** After a signal, how long the command may take to settle before the run is ended anyway. */
/** The root flags that act alone, so the same word typed as a command means the flag. `help` is a command itself. */
const ROOT_ACTIONS = new Map([['version', 'Print the version'], ['llms', 'Print the command index']]);

const SETTLE_LIMIT_MS = 2000;

/** The signals that stop a run, with the exit code of each. */
const STOP_SIGNALS = { SIGINT: ExitCode.interrupted, SIGTERM: ExitCode.terminated, SIGHUP: ExitCode.hangup } as const;
type StopSignal = keyof typeof STOP_SIGNALS;
const COMMAND_NAME = /^[a-z0-9][\w-]*( [a-z0-9][\w-]*)*$/i;
const TOPIC_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** A Markdown heading outside fenced code. */
const HEADING = /^ {0,3}#{1,6}(\s|$)/m;
const FENCED = /^ {0,3}```[\s\S]*?^ {0,3}```/gm;

const HELP_INPUT = z.object({
  name: z.array(z.string()).optional().describe('The words of a command or of a group of commands, or the name of a help topic; none for the help of the CLI')
});

const HELP_PAGE = z.object({
  kind: z.enum(['cli', 'group', 'command', 'topic']).describe('What the page is the help of'),
  name: z.string().describe('The name of the CLI, the group, the command or the topic'),
  text: z.string().describe('The page, as help prints it')
});

type HelpPage = z.output<typeof HELP_PAGE>;

/** Throws a plain Error on a definition mistake, as for a command. `taken` holds every command and group name. */
function checkTopics(topics: HelpTopic[], taken: Set<string>): void {
  const names = new Set<string>();
  const sections = new Map<string, string>();
  for (const topic of topics) {
    const owner = `The help topic "${topic.name}"`;
    if (!TOPIC_NAME.test(topic.name)) throw new Error(`${owner} has an invalid name. Use lower-case words joined by "-", for example "exit-codes".`);
    if (names.has(topic.name)) throw new Error(`${owner} is defined twice. Give each topic a unique name.`);
    if (taken.has(topic.name)) throw new Error(`${owner} has the name of a command or a group, so "help ${topic.name}" could not tell them apart. Rename the topic.`);
    if (HEADING.test(topic.body.replace(FENCED, ''))) {
      throw new Error(`${owner} has a heading in its body, but a topic body has no headings, because the reference makes the topic one section of its own. Use paragraphs and lists.`);
    }
    if (topic.section && sections.has(topic.section)) {
      throw new Error(`${owner} fills the section ${topic.section}, which the topic "${sections.get(topic.section)}" fills too. Give the section to one of them.`);
    }
    if (topic.section) sections.set(topic.section, topic.name);
    names.add(topic.name);
  }
}

const isTerminal = (stream: Readable | Writable): boolean => (stream as { isTTY?: boolean }).isTTY === true;

/** Help is fitted to the terminal, but never narrower than this, where a column of single words is harder to read than an overflow. */
const MIN_HELP_WIDTH = 40;
/** Nor wider than this, since long lines are hard to read on a wide terminal. */
const MAX_HELP_WIDTH = 100;

/** The width help is fitted to on a terminal; undefined for a pipe or a file, which get each line whole. */
function widthOf(stream: Writable): number | undefined {
  const columns = isTerminal(stream) ? (stream as { columns?: number }).columns : undefined;
  return columns ? Math.min(Math.max(columns, MIN_HELP_WIDTH), MAX_HELP_WIDTH) : undefined;
}

const quietOnClose = new WeakSet<Writable>();

/**
 * A reader that stops early (`| head`) closes the pipe, and a terminal that hangs up fails every write with EIO; the
 * output no one can read is dropped, and the run ends as it would. On a file, EIO is a disk error and is thrown.
 */
function endQuietlyOnClosedPipe(stream: Writable): void {
  if (quietOnClose.has(stream)) return;
  quietOnClose.add(stream);
  stream.on('error', (error: NodeJS.ErrnoException) => {
    const closed = error.code === 'EPIPE' || error.code === 'ERR_STREAM_DESTROYED' || (error.code === 'EIO' && isTerminal(stream));
    if (!closed) throw error;
  });
}

const isFunction = (value: unknown): boolean => typeof value === 'function';

/**
 * The kind of a command, checked against what it defines: a change must have `plan` and `apply` and no `run`, so no
 * command can run a change past the layer's approval. Throws a plain Error on a definition mistake.
 */
function kindOf(command: CommandDefinition, owner: string): Kind {
  const shape = command as unknown as Record<string, unknown>;
  const has = (key: string) => isFunction(shape[key]);
  const effect = shape.effect;
  if (effect !== 'read' && effect !== 'write' && effect !== 'destructive') {
    throw new Error(`${owner} has the effect ${JSON.stringify(effect)}. Give it "read", "write" or "destructive".`);
  }
  if (shape.passthrough !== undefined) {
    if (!has('passthrough') || has('run') || has('plan') || has('apply') || has('serve') || shape.input !== undefined || shape.positionals !== undefined) {
      throw new Error(`${owner} is a passthrough command, so it has passthrough() alone, and no input schema or positionals. Remove the rest, or remove passthrough.`);
    }
    return 'passthrough';
  }
  if (has('serve')) {
    if (shape.stdout !== 'reserved' || has('run') || has('plan') || has('apply')) {
      throw new Error(`${owner} serves a protocol, so it has serve() alone and stdout: 'reserved'. Remove run, plan and apply.`);
    }
    return 'serve';
  }
  if (shape.stdout !== undefined) throw new Error(`${owner} reserves stdout, which only a command with serve() does.`);
  if (shape.immediate !== undefined) {
    if (shape.immediate !== true || effect !== 'write' || !has('run') || has('plan') || has('apply')) {
      throw new Error(`${owner} runs at once (immediate: true), so it is a "write" with run() and no plan or apply. Give it a plan instead if it can lose data or widen access.`);
    }
    return 'immediate';
  }
  if (effect === 'read') {
    if (!has('run') || has('plan') || has('apply')) throw new Error(`${owner} is a "read" command, so it has run() and no plan or apply.`);
    return 'read';
  }
  if (!has('plan') || !has('apply') || has('run')) {
    throw new Error(
      `${owner} has the effect "${effect}", so it has plan() and apply() and no run(): the layer shows the plan, ` +
        'and calls apply only once the run approves it (--approve <id>, --yes, or a yes on a terminal). ' +
        'A write the person makes to their own local session, with nothing to approve, is immediate: true with run().'
    );
  }
  return 'change';
}

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Keeps only the given dot paths of `data`; an array maps over its elements. Each path that matched somewhere is
 * added to `matched` (in an empty array every path counts as matched, since no element can disprove it).
 */
function pick(data: unknown, paths: string[], matched: Set<string>, prefix = ''): unknown {
  if (Array.isArray(data)) {
    if (data.length === 0) paths.forEach((path) => matched.add(prefix + path));
    return data.map((item) => pick(item, paths, matched, prefix));
  }
  if (!isPlainObject(data)) return data;
  const byHead = new Map<string, string[]>();
  for (const path of paths) {
    const [head, ...rest] = path.split('.');
    byHead.set(head, [...(byHead.get(head) ?? []), rest.join('.')]);
  }
  const picked: Array<[string, unknown]> = [];
  for (const [head, tails] of byHead) {
    if (!Object.hasOwn(data, head)) continue;
    if (tails.includes('')) {
      picked.push([head, data[head]]);
      matched.add(prefix + head);
      // The parent is kept whole, and each path below it that was asked for beside it must still exist.
      const children = tails.filter(Boolean);
      if (children.length) pick(data[head], children, matched, `${prefix}${head}.`);
    } else {
      picked.push([head, pick(data[head], tails, matched, `${prefix}${head}.`)]);
    }
  }
  return Object.fromEntries(picked);
}

function unmatchedFields(unmatched: string[], command: string, data: unknown, near: string[]): { message: string; keys: string } {
  const sample = Array.isArray(data) ? data[0] : data;
  const keys = isPlainObject(sample) ? Object.keys(sample) : [];
  const meant = near.length ? ` Did you mean ${orList(near)}, ${near.length === 1 ? 'a flag' : 'flags'} of "${command}"?` : '';
  return {
    message: `--fields ${orList(unmatched.map((path) => `"${path}"`), 'and')} matched nothing in the data of "${command}".`,
    keys: `${keys.length ? `The data has the keys ${keys.join(', ')}.` : 'The data has no keys to select.'}${meant}`
  };
}

/** A value as one cell: a boolean is true or false, nothing is blank, and an object is its JSON. */
const cell = (value: unknown): string =>
  value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);

/** A data key as words: `apiEndpoint` and `api_endpoint` are "api endpoint". */
const keyWords = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();

/**
 * Rows as text under their header: aligned on a terminal; elsewhere tab-separated lines with no padding, the header
 * first, so a reader of piped text knows the columns (a script reads --json). A tab or a line break in a cell becomes
 * a space.
 */
function tableText(header: string[], rows: string[][], terminal: boolean): string {
  const lines = [header, ...rows].map((row) => row.map((value) => value.replace(/[\t\r\n]+/g, ' ')));
  return terminal ? alignColumns(lines).join('\n') : lines.map((row) => row.join('\t')).join('\n');
}

/** The data as a table. Piped, its header is the data keys as they are: the names --fields and --json use. */
function renderTable(rows: Record<string, unknown>[], terminal: boolean): string {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return tableText(terminal ? keys.map((key) => keyWords(key).toUpperCase()) : keys, rows.map((row) => keys.map((key) => cell(row[key]))), terminal);
}

function renderData(data: unknown, terminal: boolean): string {
  if (data === null || data === undefined) return '';
  if (Array.isArray(data)) {
    if (data.length === 0) return '(none)';
    return data.every(isPlainObject) ? renderTable(data, terminal) : data.map(cell).join('\n');
  }
  if (isPlainObject(data)) {
    return alignColumns(Object.entries(data).filter(([, value]) => value !== undefined).map(([key, value]) => [keyWords(key), cell(value)])).join('\n');
  }
  return String(data);
}

const stepLine = ({ command, why, when }: NextStep): string => {
  const comment = [why, when].filter(Boolean).join('. ');
  return comment ? `  ${command}  # ${comment}${when ? '.' : ''}` : `  ${command}`;
};

const nextBlock = (next: NextStep[]): string => ['Next:', ...next.map(stepLine)].join('\n');

const line = (text: string): string => (text.endsWith('\n') ? text : `${text}\n`);

/** A line of text output, which may hold a value from a server or from argv. */
const textLine = (text: string): string => line(visibleText(text));

/** How a result is written: a read answers on stdout; a change's text is its receipt, and stdout gets its bare id. */
interface Written {
  receipt: boolean;
  /** stdout is not a terminal, or the run cannot prompt: a change prints its id there for a script. */
  bareId: boolean;
}

/**
 * Writes a run's output. stdout holds only the answer: the data a read asked for, the plan of a --dry-run, the bare id
 * of a change, or one JSON document. Receipts, warnings, next steps, prompts and errors in text go to stderr. `print`
 * and `json` are for what a person asks for (help, --version, --schema, --llms). Results go to `results`: stdout, or
 * stderr for a command whose stdout is reserved. JSON is indented on a terminal and one line otherwise.
 */
class Output {
  constructor(
    readonly format: Format,
    readonly stdout: Writable,
    private readonly stderr: Writable,
    private readonly results: Writable,
    private readonly debug: boolean,
    private readonly command: string | undefined
  ) {}

  print(text: string): number {
    this.stdout.write(line(text));
    return ExitCode.ok;
  }

  json(value: unknown): number {
    return this.print(JSON.stringify(value, null, isTerminal(this.stdout) ? 2 : undefined));
  }

  version(version: string): number {
    return this.format === 'json' ? this.json({ ok: true, data: { version }, meta: { command: this.command ?? null } }) : this.print(version);
  }

  private emitJson(value: unknown): void {
    this.results.write(line(JSON.stringify(value, null, isTerminal(this.results) ? 2 : undefined)));
  }

  /**
   * A --fields path that matches nothing fails a read; after a change it is only a warning, since the change ran.
   * `near` names the input flags the person may have meant (--field beside --fields).
   */
  success(result: CommandResult, fields: string[] | undefined, effect: Effect, written: Written, near: string[] = []): number {
    const matched = new Set<string>();
    const data = fields ? pick(result.data ?? null, fields, matched) : result.data ?? null;
    const unmatched = fields?.filter((field) => !matched.has(field)) ?? [];
    const warnings = [...(result.warnings ?? [])];
    if (unmatched.length) {
      const { message, keys } = unmatchedFields(unmatched, this.command, result.data ?? null, near);
      if (effect === 'read') {
        return this.error(usageError('invalid-input', message, { hint: keys, details: { flag: '--fields', unmatched } }));
      }
      warnings.push(`${message} ${keys}`);
    }
    const next = result.next?.length ? result.next : undefined;
    if (this.format === 'json') {
      this.emitJson({ ok: true, data, meta: { command: this.command, next, warnings: warnings.length ? warnings : undefined } });
      return ExitCode.ok;
    }
    // An empty read has no row to read: a pipe gets nothing, and the sentence that says so goes to stderr.
    const empty = result.empty === true || (Array.isArray(data) && !data.length);
    const out = written.receipt || (empty && !isTerminal(this.results)) ? this.stderr : this.results;
    const body = !fields && result.text !== undefined ? result.text : renderData(data, isTerminal(out));
    if (body) out.write(textLine(body));
    if (written.receipt && written.bareId && result.id) this.results.write(textLine(result.id));
    for (const warning of warnings) this.stderr.write(textLine(`Warning: ${warning}`));
    if (next) this.stderr.write(textLine(nextBlock(next)));
    return ExitCode.ok;
  }

  error(thrown: unknown): number {
    const stack = !isCliError(thrown) && this.debug && thrown instanceof Error ? thrown.stack ?? '' : undefined;
    const error = isCliError(thrown)
      ? thrown
      : new CliError<CommandErrorCode>({
        code: 'failed',
        message: thrown instanceof Error ? thrown.message : String(thrown),
        hint: this.debug ? undefined : 'Rerun with DEBUG=1 to see the stack trace.',
        details: stack ? { stack } : undefined
      });
    const { message, cause, hint } = error;
    const next = error.next?.length ? error.next : undefined;
    if (this.format === 'json') {
      this.emitJson({
        ok: false,
        error: { code: error.code, message, cause, hint, retryable: error.retryable, userActionRequired: error.userActionRequired, details: error.details },
        meta: { command: this.command ?? null, next }
      });
      return error.exitCode;
    }
    // A cancel is the person's choice, not a failure: its message alone.
    if (error.code === 'cancelled') {
      this.stderr.write(textLine(message));
      return error.exitCode;
    }
    const lines = [`Error (${error.code}): ${message}`];
    if (cause) lines.push(`Cause: ${cause}`);
    if (hint) lines.push(`Hint: ${hint}`);
    if (next) lines.push(nextBlock(next));
    if (stack) lines.push(stack);
    this.stderr.write(textLine(lines.join('\n')));
    return error.exitCode;
  }
}

/** The variables of the agent harnesses a run knows. An agent cannot see a prompt, so a run it makes never prompts. */
export const AGENT_VARIABLES = ['AI_AGENT', 'CLAUDECODE', 'CODEX_SANDBOX', 'GEMINI_CLI', 'CURSOR_AGENT', 'OPENCODE'] as const;

/**
 * Why prompts are off, or undefined when the run can prompt. A prompt is written on stderr and read from stdin, so
 * stdout does not count: `x=$(cli table add)` still asks. The JSON format is for a program, so it never prompts.
 */
function promptBlocker(terminals: { stdin: boolean; stderr: boolean }, format: Format, layer: LayerFlags, env: NodeJS.ProcessEnv): string | undefined {
  if (layer.noInput) return '--no-input was given';
  if (!layer.tty) return '--tty=false was given';
  if (env.CI) return 'the CI environment variable is set';
  const agent = AGENT_VARIABLES.find((name) => env[name]);
  if (agent) return `${agent} is set, so an agent runs this`;
  if (format === 'json') return 'the JSON format (--json) was asked for';
  if (layer.input === '-') return 'stdin carries the input (--input -)';
  if (!terminals.stdin) return 'stdin is not a terminal';
  if (!terminals.stderr) return 'stderr is not a terminal';
  return undefined;
}

/** Whether prompts have styles: --color or --no-color, then NO_COLOR, then FORCE_COLOR, then a TERM that is not dumb. */
function colorOf(layer: LayerFlags, env: NodeJS.ProcessEnv): boolean {
  if (layer.color !== undefined) return layer.color;
  if (env.NO_COLOR) return false;
  if (env.FORCE_COLOR !== undefined) return env.FORCE_COLOR !== '0';
  return env.TERM !== 'dumb';
}

const helpStep = ({ path, step }: Scope, why: string): NextStep => step([...path, '--help'], why);

function rejectUnknownFlags(tokens: Token[], table: FlagTable, scope: Scope): void {
  const { usage } = scope;
  const unknown = tokens.find((token): token is Extract<Token, { kind: 'unknown' }> => token.kind === 'unknown');
  if (!unknown) return;
  const typed = unknown.flag.replace(/^-+/, '');
  const suggestions = suggest(kebabCase(typed) || typed, [
    ...table.flags.map((def) => ({ name: def.flag, target: def.flag })),
    ...[...table.suggestions].map(([name, def]) => ({ name, target: def.flag, meaning: true }))
  ]).map((flag) => `--${flag}`);
  throw usageError('unknown-flag', `${unknown.flag} is not a flag of "${usage}".`, {
    hint: suggestions.length ? `Did you mean ${orList(suggestions)}?` : undefined,
    next: [helpStep(scope, 'List the flags')],
    details: { flag: unknown.flag, suggestions }
  });
}

/**
 * Refuses what belongs to the command but was typed before its words, where only global flags read: a flag of its
 * input, which the next step moves after the words; a word that no flag took; and, for a command that takes its own
 * flags, every word the layer does not read. A moved flag's value is checked first, so the step never repeats a value
 * the flag would refuse.
 */
function rejectEarlyWords(tokens: Token[], line: CommandLine, scope: Scope, ownFlags: boolean, cwd: string): void {
  const early = tokens.filter((token) => token.kind !== 'separator' && line.beforePath(token.index));
  const stray = ownFlags ? undefined : early.find((token): token is Extract<Token, { kind: 'positional' }> => token.kind === 'positional');
  if (stray) {
    throw usageError('unexpected-argument', `A word before "${scope.usage}" is neither a global flag nor the value of one.`, {
      hint: `${stray.afterSwitch ? `--${stray.afterSwitch.flag} takes a value only inline, as --${stray.afterSwitch.flag}=false. ` : ''}Put the arguments and flags of a command after its words.`,
      next: [helpStep(scope, 'List the arguments and flags')],
      details: stray.afterSwitch ? { flag: `--${stray.afterSwitch.flag}` } : undefined
    });
  }
  const moving = early.filter((token) => (ownFlags ? token.kind === 'unknown' || token.kind === 'positional' : token.kind === 'flag' && token.def.scope === 'input'));
  if (!moving.length) return;
  // A step that moved a value the flag refuses would fail again, so such a run gets the reason in place of the step.
  const refused = moving.flatMap((token) => {
    if (token.kind !== 'flag') return [];
    try {
      coerceFlag(token.def, [token.value], `--${token.def.flag}`, cwd);
      return [];
    } catch (error) {
      if (isCliError(error)) return [error.message];
      throw error;
    }
  });
  const flags = moving.flatMap((token) => (token.kind === 'flag' ? [`--${token.def.flag}`] : token.kind === 'unknown' ? [token.flag] : []));
  const one = flags.length === 1;
  throw usageError(
    'flag-before-command',
    ownFlags
      ? `"${scope.usage}" takes its own flags, and they go after its command words.`
      : `${orList(flags, 'and')} ${one ? 'is a flag' : 'are flags'} of "${scope.usage}", so ${one ? 'it goes' : 'they go'} after its command words.`,
    refused.length
      ? {
        hint: `${refused.join(' ')} Put ${one ? 'it' : 'them'} after the command words with a valid value.`,
        next: [helpStep(scope, 'List the arguments and flags')],
        details: { flags }
      }
      : {
        hint: 'Only global flags can come before the command words. The next step moves the rest after them.',
        next: [line.moved(moving, 'Run it with the flags after the command words')],
        details: { flags }
      }
  );
}

/** --schema prints the input schema and runs nothing, so input beside it means the person wanted the command to run. */
function rejectInputBesideSchema(tokens: Token[], table: FlagTable, layer: LayerFlags, scope: Scope): void {
  const input = layer.input !== undefined || tokens.some((token) => token.kind === 'positional' || (token.kind === 'flag' && token.def.scope === 'input'));
  if (!input) return;
  const near = inputFlagsNear(table, 'schema');
  throw usageError('invalid-input', `--schema prints the input schema of "${scope.usage}" and runs nothing, so it takes no input beside it.`, {
    hint: `${near.length ? `Did you mean ${orList(near)}? ` : ''}To see the schema, run "${scope.usage} --schema" alone.`,
    next: [scope.step([...scope.path, '--schema'], 'See the input schema')],
    details: { flag: '--schema' }
  });
}

/** A path of `--fields`: data keys joined by dots, such as owner.name. */
const DATA_PATH = /^[\w$-]+(\.[\w$-]+)*$/;

/** Whether a value of `schema` can hold `path`, through lists, unions and records; a part the schema leaves open can. */
function hasPath(schema: JSONSchema | undefined, path: string[]): boolean {
  if (!path.length || !isPlainObject(schema) || schema.$ref) return true;
  const branches = schema.anyOf ?? schema.oneOf ?? schema.allOf;
  if (branches) return branches.some((branch) => hasPath(branch, path));
  if (schema.items) return hasPath(schema.items, path);
  const [head, ...rest] = path;
  const property = own(schema.properties, head);
  if (property) return hasPath(property, rest);
  const { additionalProperties } = schema;
  if (isPlainObject(additionalProperties)) return hasPath(additionalProperties, rest);
  if (additionalProperties === false) return false;
  return !schema.properties && (schema.type === undefined || schema.type === 'object');
}

/**
 * Checks `--fields` before the command runs or plans: each item is a data path, and one the output schema has when
 * the command declares it. An input flag near `--fields` (such as `--field`) is named, and the step moves the value to it.
 */
function rejectBadFields(fields: string[] | undefined, output: JSONSchema | undefined, table: FlagTable, line: CommandLine, scope: Scope): void {
  if (!fields) return;
  const malformed = fields.findIndex((path) => !DATA_PATH.test(path));
  const absent = malformed === -1 && output ? fields.findIndex((path) => !hasPath(output, path.split('.'))) : -1;
  const at = malformed === -1 ? absent : malformed;
  if (at === -1) return;
  const { usage, path, step } = scope;
  const near = inputFlagsNear(table, 'fields');
  const meant = near.length ? ` Did you mean ${orList(near)}, ${near.length === 1 ? 'a flag' : 'flags'} of "${usage}"?` : '';
  const target = near.length === 1 ? table.lookup.get(near[0].slice(2)) : undefined;
  const moved = target && target.kind.kind !== 'boolean'
    ? [line.followUp((target.kind.kind === 'list' ? fields : [fields.join(',')]).map((value) => `--${target.flag}=${value}`), { why: `Pass it as --${target.flag}`, drop: ['--fields'] })]
    : [];
  const [problem, about] = malformed === -1
    ? [`is not a path in the output of "${usage}"`, `Run "${usage} --schema" to see the output.`]
    : ['is not a data path', 'It takes the paths of the data to keep, comma-separated, such as id,owner.name.'];
  throw usageError('invalid-input', `--fields is not valid: item ${at + 1} ${problem}.`, {
    hint: `${about}${meant}`,
    next: [...moved, step([...path, '--help'], 'List the flags')],
    details: { flag: '--fields', ...(near.length ? { suggestions: near } : {}) }
  });
}

function rejectPositionals(tokens: Token[], scope: Scope): void {
  const { usage } = scope;
  const extra = tokens.find((token): token is Extract<Token, { kind: 'positional' }> => token.kind === 'positional');
  if (!extra) return;
  throw usageError('unexpected-argument', `"${usage}" takes no arguments.`, {
    next: [helpStep(scope, 'List the commands')]
  });
}

/** How the usage line names an input: `<name>` for an argument, `--flag` for a flag. */
const inputName = (def: FlagDef, positionals: readonly string[]): string =>
  positionals.includes(def.property) ? `<${def.flag}>` : `--${def.flag}`;

/** The value a step gives a missing input: the one value its schema takes, its first example, or a placeholder. */
function stepValue(def: FlagDef): { value: unknown; from: 'const' | 'example' | 'placeholder' } {
  if ('const' in def.schema) return { value: def.schema.const, from: 'const' };
  if (def.schema.examples?.length) return { value: def.schema.examples[0], from: 'example' };
  return { value: { placeholder: def.flag }, from: 'placeholder' };
}

/** `step` is the given input with a value for each missing one, from `stepValue`; `reasons` say why they are needed. */
function missingInput(scope: Scope, missing: string[], reasons: string[], blocker: string, step: NextStep): CliError {
  const { usage } = scope;
  return usageError('missing-input', `"${usage}" needs ${orList(missing, 'and')}.`, {
    cause: `Prompts are off: ${blocker}.`,
    hint: [...reasons, `Pass ${orList(missing, 'and')}, or the whole input with --input.`].join(' '),
    next: [step, scope.step([...scope.path, '--schema'], 'See every input property')],
    details: { missing }
  });
}

type ApprovalFlag = 'dryRun' | 'yes' | 'approve';

/**
 * What each kind of command does with the layer's approval flags: why it refuses one, or null where it takes it.
 * Every kind names every flag, so a new kind or flag cannot be left out. A passthrough command owns its flags.
 */
const APPROVAL_FLAGS: Record<Exclude<Kind, 'passthrough'>, Record<ApprovalFlag, string | null>> = {
  read: { dryRun: null, yes: null, approve: 'it only reads, so it has no plan to approve' },
  change: { dryRun: null, yes: null, approve: null },
  immediate: { dryRun: 'it changes at once', yes: null, approve: 'it changes at once, with no plan to approve' },
  serve: { dryRun: 'it serves a protocol, and its client approves each change', yes: 'its client approves each change', approve: 'its client approves each change' }
};

/** Refuses an approval flag the kind does not take, and --approve beside --yes or --dry-run: --approve applies one plan. */
function rejectApprovalFlags(kind: Exclude<Kind, 'passthrough'>, layer: LayerFlags, scope: Scope): void {
  const refused = APPROVAL_FLAGS[kind];
  if (layer.dryRun && refused.dryRun) {
    throw usageError('dry-run-unsupported', `"${scope.usage}" has no dry run: ${refused.dryRun}.`, {
      hint: 'Run it without --dry-run.',
      next: [helpStep(scope, 'See what the command changes')],
      details: { flag: '--dry-run' }
    });
  }
  if (layer.approve !== undefined) {
    const beside = layer.yes ? '--yes' : layer.dryRun ? '--dry-run' : undefined;
    if (refused.approve || beside) {
      throw usageError(
        'invalid-input',
        refused.approve
          ? `--approve does not apply to "${scope.usage}": ${refused.approve}.`
          : `--approve and ${beside} do not go together: --approve applies one plan, and ${beside === '--yes' ? '--yes applies any non-destructive plan' : '--dry-run applies none'}.`,
        {
          hint: refused.approve ? 'Run it without --approve.' : `Give --approve <id> alone, or ${beside} alone.`,
          next: [helpStep(scope, 'See what the command changes')],
          details: { flag: '--approve' }
        }
      );
    }
  }
  if (layer.yes && refused.yes) {
    throw usageError('invalid-input', `--yes does not apply to "${scope.usage}": ${refused.yes}.`, {
      hint: 'Run it without --yes.',
      next: [helpStep(scope, 'See what the command serves')],
      details: { flag: '--yes' }
    });
  }
}

const interrupted = (by: StopSignal, after: string, more: Pick<CliErrorInit<CommandErrorCode>, 'cause' | 'hint' | 'next' | 'details'> = {}): CliError<CommandErrorCode> =>
  layerError({ code: 'interrupted', message: `The command was interrupted (${by})${after}`, ...more, exitCode: STOP_SIGNALS[by] });

/**
 * The signal that stopped a run, once one did; whether the command had started then; and whether it could change
 * anything yet: a read never can, and a planned change only once its apply starts.
 */
interface Stop {
  by?: StopSignal;
  running?: boolean;
  changing?: boolean;
}

const READING = ' while it read its input. Nothing ran.';

/** A usage error of a command that names no next step gets the step every such error has: the command's --schema. */
function withSchemaStep(error: unknown, scope: Scope): unknown {
  if (!isLayerError(error) || error.exitCode !== ExitCode.usage || error.next?.length) return error;
  const { code, message, cause, hint, retryable, exitCode, details } = error;
  return layerError({ code, message, cause, hint, retryable, exitCode, details, next: [scope.step([...scope.path, '--schema'], 'See the input schema')] });
}

/**
 * Runs `work` to the end, or until a stop signal: then it aborts the signal, waits up to SETTLE_LIMIT_MS for `work`
 * to settle, or less if a second signal comes, and fails with `interrupted` whatever `work` did after the abort. The
 * abort is watched before `work` starts, so a signal in its first synchronous step counts too.
 */
async function untilStopped<T>(controller: AbortController, stop: Stop, work: () => Promise<T>): Promise<T> {
  let again = (): void => undefined;
  const second = new Promise<'again'>((resolve) => {
    again = () => resolve('again');
  });
  const handlers = (Object.keys(STOP_SIGNALS) as StopSignal[]).map((name) => {
    const handler = (): void => {
      if (stop.by) return again();
      stop.by = name;
      controller.abort();
    };
    process.on(name, handler);
    return () => process.off(name, handler);
  });
  const aborted = new Promise<false>((resolve) => controller.signal.addEventListener('abort', () => resolve(false), { once: true }));
  try {
    const task = work();
    const settled = task.then(() => true, () => true);
    if (await Promise.race([settled, aborted])) return await task;
    let timer: ReturnType<typeof setTimeout>;
    const limit = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), SETTLE_LIMIT_MS);
    });
    const stopped = await Promise.race([settled, limit, second]);
    clearTimeout(timer);
    const by = stop.by ?? 'SIGINT';
    if (!stop.running) throw interrupted(by, READING);
    const after = stop.changing ? '.' : '. Nothing changed.';
    if (stopped === true) {
      // A command says what is true after the abort with its own `interrupted` error; any other error is the abort's echo.
      const failure = await task.then((): unknown => undefined, (error: unknown) => error);
      const said = isCliError(failure) && !isLayerError(failure) && failure.code === 'interrupted';
      throw interrupted(by, after, said ? { cause: failure.message, hint: failure.hint, next: failure.next, details: failure.details } : {});
    }
    throw interrupted(by, after, {
      cause: stopped === 'again'
        ? `A second signal ended it at once${stop.changing ? ', so a change may be partly made' : ''}.`
        : `The command did not stop within ${SETTLE_LIMIT_MS / 1000} s of the signal, so it was ended where it was${stop.changing ? ': a change may be partly made' : ''}.`
    });
  } finally {
    handlers.forEach((remove) => remove());
  }
}

/** Resolves once what was written to `stream` is handed on, so the process can end without cutting it. */
const flushed = (stream: Writable): Promise<void> =>
  new Promise((resolve) => (stream.writableEnded || stream.destroyed ? resolve() : stream.write('', () => resolve())));

/** A run whose event loop emptied before it settled: nothing it waits for can still finish. */
const endedWithoutAnswer = (): CliError<CommandErrorCode> => layerError({
  code: 'failed',
  message: 'The command ended without an answer.',
  cause: 'It was left waiting for work that can no longer finish, such as a request whose connection closed with no reply.',
  hint: 'Check the state before you rerun it, because a change may be partly made. If it happens again, report it with the command you ran.',
  exitCode: ExitCode.failure
});

const positionalsOf = (command: CommandDefinition): string[] => ('passthrough' in command ? [] : command.positionals ?? []);

/** At an equal distance a suggestion names the command that changes least first: a guess must not widen what runs. */
const EFFECT_RANK: Record<Effect, number> = { read: 0, write: 1, destructive: 2 };

/** The names of the visible commands and the words that only mean them, for "did you mean": more words matched rank first. */
const commandSources = (commands: CommandDefinition[]) =>
  commands.filter((command) => !command.hidden).flatMap((command) =>
    [command.name, ...(command.suggestFor ?? [])].map((name, index) => ({
      name,
      target: command.name,
      meaning: index > 0,
      rank: [-name.split(' ').length, EFFECT_RANK[command.effect]]
    })));

export function createCli(definition: CliConfig): Cli {
  const reserved = definition.commands.find((command) => command.name === 'help' || command.name.startsWith('help '));
  if (reserved) {
    throw new Error(
      `The command "${reserved.name}" uses the name help, which is built into the command layer: it prints the help of the CLI, of a command or a group, and of a help topic. Rename the command.`
    );
  }
  const byName = new Map<string, CommandDefinition>();
  const kinds = new Map<CommandDefinition, Kind>();
  const groups = new Set<string>();
  const shown = new Map<CommandDefinition, Shown>();
  const topics = definition.topics ?? [];

  /** The page `help <words>` prints: of the CLI, a command, a group or a topic; any other words are unknown-topic. */
  function helpPage(words: string[], next: StepBuilder, width?: number): HelpPage {
    const name = words.join(' ');
    if (!words.length) return { kind: 'cli', name: config.name, text: rootHelp(config, rootTable, width) };
    const command = byName.get(name);
    if (command) return { kind: 'command', name, text: commandHelp(config, command, shownOf(command), width) };
    if (groups.has(name)) return { kind: 'group', name, text: groupHelp(config, name, width) };
    const topic = topics.find((item) => item.name === name);
    if (topic) return { kind: 'topic', name, text: topicPage(topic, config.name, width) };
    const suggestions = suggest(name, [
      ...commandSources(config.commands),
      ...[...groups, ...topics.map((item) => item.name)].map((item) => ({ name: item, target: item }))
    ]);
    throw usageError('unknown-topic', `"${name}" is not a command, a group of commands or a help topic of ${config.name}.`, {
      hint: suggestions.length ? `Did you mean ${orList(suggestions.map((item) => `"${item}"`))}?` : `Run "${config.name} help" to list the commands and the help topics.`,
      next: [next(['help'], 'List the commands and the help topics')],
      details: { suggestions }
    });
  }

  const help: ReadCommand<typeof HELP_INPUT, HelpPage> = {
    name: 'help',
    summary: 'Show the help of a command or topic',
    effect: 'read',
    positionals: ['name'],
    input: HELP_INPUT,
    output: HELP_PAGE,
    run: ({ name = [] }, ctx) => {
      const page = helpPage(name, ctx.next);
      const width = widthOf(ctx.stdout);
      return { data: page, text: width ? helpPage(name, ctx.next, width).text : page.text };
    }
  };
  const config: CliConfig = { ...definition, topics, commands: [...definition.commands, help] };
  const globalsJson = config.globals ? jsonSchemaOf(config.globals, 'input') : undefined;
  const globalSource = { scope: 'global' as const, schema: config.globals, json: globalsJson, suggestFor: config.flagSuggestFor };
  const layerSource = { scope: 'layer' as const, schema: LAYER_INPUT, json: LAYER_FLAGS, suggestFor: LAYER_SUGGEST_FOR };
  const rootTable = buildFlagTable(`The CLI "${config.name}"`, [globalSource, layerSource]);

  for (const command of config.commands) {
    const owner = `The command "${command.name}"`;
    if (!COMMAND_NAME.test(command.name)) {
      throw new Error(`${owner} has an invalid name. Use words separated by single spaces, for example "table add".`);
    }
    if (byName.has(command.name)) throw new Error(`${owner} is defined twice. Give each command a unique name.`);
    kinds.set(command, kindOf(command, owner));
    const input = 'passthrough' in command ? undefined : command.input;
    const inputJson = input ? jsonSchemaOf(input, 'input') : undefined;
    for (const name of positionalsOf(command)) {
      if (!own(inputJson?.properties, name)) {
        throw new Error(`${owner} lists the positional "${name}", but its input schema has no such property. Add the property, or remove the positional.`);
      }
    }
    const output = 'passthrough' in command ? undefined : command.output;
    shown.set(command, {
      input: inputJson,
      output: output ? jsonSchemaOf(output, 'output') : undefined,
      table: buildFlagTable(owner, [{ scope: 'input', schema: input, json: inputJson, suggestFor: 'passthrough' in command ? undefined : command.flagSuggestFor }, globalSource, layerSource])
    });
    byName.set(command.name, command);
    const words = command.name.split(' ');
    for (let length = 1; length < words.length; length++) groups.add(words.slice(0, length).join(' '));
  }
  checkTopics(topics, new Set([...byName.keys(), ...groups]));
  for (const word of Object.keys(config.unknownWords ?? {})) {
    if (byName.has(word) || groups.has(word)) {
      throw new Error(`The word "${word}" of unknownWords is a command or a group, which the layer runs or lists. Remove it from unknownWords.`);
    }
  }
  for (const command of config.commands) {
    for (const words of command.suggestFor ?? []) {
      if (!COMMAND_NAME.test(words)) throw new Error(`The command "${command.name}" is suggested for "${words}", which are not command words. Use words separated by single spaces.`);
      if (byName.has(words) || groups.has(words)) {
        throw new Error(`The command "${command.name}" is suggested for "${words}", but that is a command or a group, which the layer runs or lists. Remove it from suggestFor.`);
      }
    }
  }

  const shownOf = (command: CommandDefinition): Shown => shown.get(command);
  const manifest = () => buildManifest(config, globalsJson, shownOf);

  /**
   * The command the words of argv name, found before any flag is judged, so that a flag of the command typed before
   * its words is reported against it. Only a global flag reads before the command is known, so a word right after a
   * flag the CLI does not know may be that flag's value: the command path may start after such words, and no other.
   */
  function resolve(argv: string[]): Resolution {
    const words: Array<{ value: string; index: number; mayBeValue: boolean }> = [];
    let leading: number | undefined;
    let previous: Token | undefined;
    for (const token of tokenize(argv, rootTable)) {
      if (token.kind === 'separator') break;
      if (token.kind === 'unknown') leading ??= words.length;
      if (token.kind === 'positional') {
        // A word after a bare switch, or after a flag the root does not know, may be meant as its value: not a command word.
        const mayBeValue = token.afterSwitch !== undefined || (previous?.kind === 'unknown' && previous.index === token.index - 1 && !argv[previous.index].includes('='));
        words.push({ value: token.value, index: token.index, mayBeValue });
      }
      previous = token;
    }
    const named = (from: number, to: number): string => words.slice(from, to).map((word) => word.value).join(' ');
    const indexes = (from: number, to: number) => new Set(words.slice(from, to).map((word) => word.index));
    for (let start = 0; start < words.length && (start === 0 || words[start - 1].mayBeValue); start++) {
      const stop = leading !== undefined && leading >= start ? leading : words.length;
      for (let end = words.length; end > start; end--) {
        const command = byName.get(named(start, end));
        if (command) {
          // A 0-positional command that is also a group prefix yields to unknownCommand when a subcommand word follows.
          const subcommandFollows =
            !('passthrough' in command) &&
            groups.has(command.name) &&
            positionalsOf(command).length === 0 &&
            end < stop &&
            !words[end].mayBeValue;
          if (!subcommandFollows) return { kind: 'command', command, path: indexes(start, end) };
        }
      }
    }
    const typed = leading ?? words.length;
    if (typed === 0) return { kind: 'root' };
    return groups.has(named(0, typed))
      ? { kind: 'group', group: named(0, typed), path: indexes(0, typed) }
      : { kind: 'unknown', words: words.slice(0, typed).map((word) => word.value) };
  }

  function unknownCommand(words: string[], step: StepBuilder): CliError {
    const action = words.length === 1 ? ROOT_ACTIONS.get(words[0]) : undefined;
    if (action) {
      const flag = `--${words[0]}`;
      return usageError('unknown-command', `"${words[0]}" is not a ${config.name} command.`, {
        hint: `Did you mean "${config.name} ${flag}"?`,
        next: [step([flag], action)],
        details: { suggestions: [flag] }
      });
    }
    let length = 1;
    while (length < words.length && groups.has(words.slice(0, length).join(' '))) length++;
    const attempted = words.slice(0, length).join(' ');
    const group = length > 1 ? words.slice(0, length - 1).join(' ') : undefined;
    const known = group === undefined && config.unknownWords && Object.hasOwn(config.unknownWords, words[0]) ? config.unknownWords[words[0]] : undefined;
    if (known) {
      return usageError('unknown-command', `"${attempted}" is not a ${config.name} command.`, { hint: known.hint, next: known.next(step), details: { suggestions: [] } });
    }
    const suggestions = suggest((name) => words.slice(0, name.split(' ').length).join(' '), commandSources(config.commands));
    const listingPath = group ? group.split(' ') : [];
    const listing = [config.name, ...listingPath].join(' ');
    return usageError('unknown-command', `"${attempted}" is not a ${config.name} command.`, {
      hint: suggestions.length
        ? `Did you mean ${orList(suggestions.map((name) => `"${name}"`))}?`
        : `Run "${listing} --help" to list the commands.`,
      next: [helpStep({ usage: listing, path: listingPath, step }, 'List the commands')],
      details: { suggestions }
    });
  }

  function showRegistry(resolution: Extract<Resolution, { kind: 'root' | 'group' }>, tokens: Token[], output: Output, cwd: string, step: StepBuilder): number {
    const path = resolution.kind === 'group' ? resolution.group.split(' ') : [];
    const scope: Scope = { usage: [config.name, ...path].join(' '), path, step };
    rejectUnknownFlags(tokens, rootTable, scope);
    rejectPositionals(tokens, scope);
    const layer = readLayerFlags(tokens, cwd);
    const width = widthOf(output.stdout);
    const help = resolution.kind === 'group' ? groupHelp(config, resolution.group, width) : rootHelp(config, rootTable, width);
    if (layer.help) return output.print(help);
    if (layer.version) return output.version(config.version);
    if (layer.llms) return layer.format === 'json' ? output.json(manifest()) : output.print(llmsIndex(config, shownOf));
    if (layer.schema) {
      const example = config.commands.find((command) => !command.hidden)?.name ?? '<command>';
      throw usageError('invalid-input', '--schema needs a command.', {
        hint: `Name the command first, for example "${config.name} ${example} --schema".`,
        details: { flag: '--schema' }
      });
    }
    return output.print(help);
  }

  /** The values of the CLI's global flags, parsed by its zod schema; `lenient` keeps what reads for a passthrough command. */
  function readGlobals(tokens: Token[], cwd: string, lenient: boolean): Record<string, unknown> {
    const values = readScope(tokens, 'global', cwd, lenient);
    if (!config.globals) return values;
    if (lenient) {
      const parsed = config.globals.safeParse(values);
      return parsed.success ? parsed.data : values;
    }
    const labels = new Map(Object.keys(values).map((property) => [property, `--${kebabCase(property)}`]));
    return parseInput(config.globals, globalsJson, values, labels, { whole: config.name, fromInput: false, schemaHint: `Run "${config.name} --help" to see the global flags.` });
  }

  async function runCommand(
    command: CommandDefinition,
    tokens: Token[],
    rest: string[],
    line: CommandLine,
    step: StepBuilder,
    output: Output,
    io: CliIO & { stdout: Writable; stderr: Writable; env: NodeJS.ProcessEnv; cwd: string }
  ): Promise<number> {
    const kind = kinds.get(command);
    const { table, input: inputJson } = shownOf(command);
    const usage = `${config.name} ${command.name}`;
    const scope: Scope = { usage, path: command.name.split(' '), step };
    // A passthrough command owns its arguments, so the layer reads its own flags there without refusing any.
    const lenient = kind === 'passthrough';
    const layer = readLayerFlags(tokens, io.cwd, lenient);
    const cwd = layer.cwd ? resolvePath(io.cwd, layer.cwd) : io.cwd;
    if (!lenient) rejectUnknownFlags(tokens, table, scope);
    rejectEarlyWords(tokens, line, scope, lenient, cwd);
    if (!lenient) {
      if (layer.help) return output.print(commandHelp(config, command, shownOf(command), widthOf(output.stdout)));
      if (layer.version) return output.version(config.version);
      if (layer.llms) return layer.format === 'json' ? output.json(manifest()) : output.print(llmsIndex(config, shownOf));
      if (layer.schema) {
        rejectInputBesideSchema(tokens, table, layer, scope);
        return output.json(commandSchema(command, shownOf(command)));
      }
      rejectApprovalFlags(kind, layer, scope);
      // A dry run prints the plan, not the output, so only the grammar of its paths is checked before it runs.
      rejectBadFields(layer.fields, kind === 'change' && layer.dryRun ? undefined : shownOf(command).output, table, line, scope);
    }

    const stdin = (): Readable => io.stdin ?? process.stdin;
    const blocker = promptBlocker({ stdin: io.stdin ? isTerminal(io.stdin) : isatty(0), stderr: isTerminal(io.stderr) }, output.format, layer, io.env);
    const interactive = blocker === undefined;
    const controller = new AbortController();
    const stop: Stop = {};
    const globals = readGlobals(tokens, cwd, lenient);
    let prompter: Inquirerer | undefined;
    const ctx: CommandContext = {
      cliName: config.name,
      invocation: line.invocation,
      followUp: (flags, options) => {
        if (options.command !== undefined && !byName.has(options.command)) {
          throw new Error(`followUp cannot use "${options.command}", because it is not a command of ${config.name}. Name a registered command.`);
        }
        return line.followUp(flags, options);
      },
      next: step,
      nextFor: (name, input, why, options) => {
        const target = byName.get(name);
        if (!target) throw new Error(`nextFor cannot build a step for "${name}", because it is not a command of ${config.name}. Name a registered command.`);
        return step([...name.split(' '), ...inputWords(positionalsOf(target), shownOf(target).table, input, `${config.name} ${name}`)], why, options);
      },
      cwd,
      interactive,
      format: output.format,
      dryRun: layer.dryRun,
      yes: layer.yes,
      ...(layer.approve === undefined ? {} : { approve: layer.approve }),
      globals,
      signal: controller.signal,
      // A getter, so that process.stdin is only opened when the command reads it.
      get stdin(): Readable {
        return stdin();
      },
      table: (header, rows) => tableText(header, rows, isTerminal(io.stdout)),
      stdout: io.stdout,
      stderr: io.stderr,
      env: io.env,
      get prompter(): Inquirerer {
        // inquirerer styles its prompts through this one instance of yanse, which reads no NO_COLOR itself.
        yanse.enabled = colorOf(layer, io.env);
        // A layer prompt keeps the output of earlier commands on the screen, and a prompt with no answer cancels the command.
        prompter ??= new Inquirerer({
          noTty: !interactive,
          input: stdin(),
          output: io.stderr,
          clearScreen: false,
          // Ctrl-C and the end of the input both cancel: the person stopped the command, so nothing changed.
          onCancel: () => canceled()
        });
        return prompter;
      }
    };

    /** The input, read from --input, the arguments and the flags, asked for on a terminal, then parsed by zod once. */
    const readValues = async (): Promise<Record<string, unknown>> => {
      const schema = (command as { input?: InputSchema }).input;
      const { values, labels, missing } = await readInput({
        table,
        positionals: positionalsOf(command),
        tokens,
        input: layer.input,
        cwd,
        scope,
        line,
        readStdin: () => readAll(stdin())
      });
      if (!schema) return values;
      const check: InputCheck = { whole: usage, fromInput: layer.input !== undefined, schemaHint: `Run "${usage} --schema" to see the input.` };
      if (missing.length && !interactive) {
        const positionals = positionalsOf(command);
        const names = (defs: FlagDef[]) => orList(defs.map((def) => inputName(def, positionals)), 'and');
        const fills = missing.map((def) => ({ def, ...stepValue(def) }));
        const filled = { ...values, ...Object.fromEntries(fills.map(({ def, value }) => [def.property, value])) };
        const from = (source: string) => fills.filter((fill) => fill.from === source).map((fill) => fill.def);
        // The step carries the given values, so one that does not fit is the error to fix first.
        parseInput(schema, inputJson, filled, labels, { ...check, pending: new Set(from('placeholder').map((def) => def.property)) });
        const known = [...from('const').map((def) => inputName(def, positionals)), ...(from('example').length ? [`the example of ${names(from('example'))}`] : [])];
        const why = from('placeholder').length
          ? `Fill in ${names(from('placeholder'))}, then run it${known.length ? ` with ${orList(known, 'and')}` : ''}`
          : `Run it with ${orList(known, 'and')}`;
        // The step runs this command again, so it keeps the layer flags as typed; the step builder adds the carried ones.
        const layerWords = line.typed((def) => def.scope === 'layer' && def.property !== 'input' && def.schema['x-carry'] !== true);
        const step = scope.step([...scope.path, ...inputWords(positionals, shownOf(command).table, filled, usage), ...layerWords], why);
        const reasons = missing.flatMap((def) => (typeof def.schema['x-needed'] === 'string' ? [def.schema['x-needed']] : []));
        throw missingInput(scope, missing.map((def) => inputName(def, positionals)), reasons, blocker, step);
      }
      const answered = missing.length ? { ...values, ...(await askFor(missing, ctx.prompter, cwd)) } : values;
      return parseInput(schema, inputJson, answered, labels, check);
    };

    // A run reads its input, then runs the command: an interrupt while it reads stops it before the command starts.
    const runIt = async (): Promise<CommandResult | undefined> => {
      stop.changing = kind !== 'change' && command.effect !== 'read';
      if (kind === 'passthrough') {
        stop.running = true;
        return (command as PassthroughCommand).passthrough(parseArgv(['', '', ...rest]), ctx);
      }
      const input = await readValues();
      if (controller.signal.aborted) throw interrupted(stop.by ?? 'SIGINT', READING);
      stop.running = true;
      switch (kind) {
      case 'read':
      case 'immediate':
        return (command as { run(input: unknown, ctx: CommandContext): Promise<CommandResult> }).run(input, ctx);
      case 'serve':
        return (command as { serve(input: unknown, ctx: CommandContext): Promise<CommandResult> }).serve(input, ctx);
      case 'change':
        return runChange(command as ChangeCommand, input, ctx, layer.dryRun, {
          globals,
          schema: { input: inputJson, globals: globalsJson },
          blocker,
          inputFromStdin: layer.input === '-',
          forAgent: config.actsForAgent?.(globals) === true,
          applying: () => {
            stop.changing = true;
          }
        });
      }
    };

    try {
      const result = await untilStopped(controller, stop, runIt);
      if (lenient && result?.data === undefined) return ExitCode.ok;
      const receipt = kind === 'immediate' || (kind === 'change' && !layer.dryRun);
      return output.success(result, lenient ? undefined : layer.fields, command.effect, { receipt, bareId: !isTerminal(io.stdout) || !interactive }, inputFlagsNear(table, 'fields'));
    } finally {
      prompter?.close();
    }
  }

  async function run(argv: string[] = process.argv.slice(2), io: CliIO = {}): Promise<number> {
    const stdout = io.stdout ?? process.stdout;
    const stderr = io.stderr ?? process.stderr;
    endQuietlyOnClosedPipe(stdout);
    endQuietlyOnClosedPipe(stderr);
    const env = io.env ?? process.env;
    const cwd = io.cwd ?? process.cwd();
    const resolution = resolve(argv);
    const command = resolution.kind === 'command' ? resolution.command : undefined;
    const restIndexes = argv.map((_, index) => index).filter((index) => !('path' in resolution && resolution.path.has(index)));
    const rest = restIndexes.map((index) => argv[index]);
    const table = command ? shownOf(command).table : rootTable;
    const breaks = new Set(restIndexes.flatMap((at, index) => (index > 0 && at !== restIndexes[index - 1] + 1 ? [index] : [])));
    const tokens = tokenize(rest, table, breaks);
    // Every step of this run, the layer's own and the command's, keeps the flags that choose its target (x-carry),
    // right after the CLI name, and no flag that only describes this run.
    const step = stepBuilder(config.name, argv, tokens, (index) => restIndexes[index], table);
    const format = requestedFormat(tokens) ?? 'text';
    const results = command && 'stdout' in command && command.stdout === 'reserved' ? stderr : stdout;
    const output = new Output(format, stdout, stderr, results, Boolean(env.DEBUG), command?.name);
    // Without this, a run left waiting for nothing would end with exit 0 and no answer.
    const unsettled = (): void => {
      process.exitCode = output.error(endedWithoutAnswer());
    };
    process.once('beforeExit', unsettled);
    try {
      switch (resolution.kind) {
      case 'unknown':
        throw unknownCommand(resolution.words, step);
      case 'root':
      case 'group':
        return showRegistry(resolution, tokens, output, cwd, step);
      case 'command': {
        const { command: resolved } = resolution;
        const path = [...resolution.path].sort((a, b) => a - b);
        const line = commandLine(config.name, `${config.name} ${resolved.name}`, argv, path, (index) => restIndexes[index], tokens, table);
        try {
          return await runCommand(resolved, tokens, argv.slice(path[path.length - 1] + 1), line, step, output, { ...io, stdout, stderr, env, cwd });
        } catch (error) {
          throw withSchemaStep(error, { usage: `${config.name} ${resolved.name}`, path: resolved.name.split(' '), step });
        }
      }
      }
    } catch (error) {
      const code = output.error(error);
      // A signal stopped the run: its answer is out, so the process ends, and with it what the command left running.
      if (isLayerError(error) && error.code === 'interrupted') {
        await Promise.all([flushed(stdout), flushed(stderr)]);
        (io.exit ?? process.exit)(code);
      }
      return code;
    } finally {
      process.off('beforeExit', unsettled);
    }
  }

  return { run, manifest };
}

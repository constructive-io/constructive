import type { ConfirmPrompt } from '@agentic-kit/harness';
import type { Inquirerer } from 'inquirerer';
import type { Readable, Writable } from 'stream';
import type { z } from 'zod';

export type JSONSchemaType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';

/** The JSON Schema the layer makes from zod: what it reads flags from and prints in help, --schema and the manifest. */
export interface JSONSchema {
  type?: JSONSchemaType | JSONSchemaType[];
  title?: string;
  description?: string;
  enum?: readonly unknown[];
  const?: unknown;
  default?: unknown;
  examples?: unknown[];
  properties?: Record<string, JSONSchema>;
  required?: readonly string[];
  additionalProperties?: boolean | JSONSchema;
  items?: JSONSchema;
  anyOf?: JSONSchema[];
  oneOf?: JSONSchema[];
  allOf?: JSONSchema[];
  /**
   * Set with `.meta({ 'x-delivery': true })` on an input that only says how a secret arrives, such as
   * `password_stdin`: an approval of a plan leaves it out, so the step that adds it still applies that plan.
   */
  'x-delivery'?: boolean;
  /** On a global flag: the flag chooses the target of a run (a backend, a directory), so next steps repeat it. */
  'x-carry'?: boolean;
  /** The one-letter short form of a flag of the command layer (`-y`); a command or a CLI global cannot declare one. */
  'x-short'?: string;
  [keyword: string]: unknown;
}

export type Effect = 'read' | 'write' | 'destructive';

/** The input of a command: a zod object, strict or not, each property a flag. */
export type InputSchema = z.ZodObject<any, any>;

export interface NextStep {
  /** The line quoted for POSIX shells (sh, bash, zsh), for a person to read. fish reads it differently: run `argv`. */
  command: string;
  /** The exact words to run, the CLI name first. */
  argv: string[];
  /** The words of `argv` that a caller must replace before running it, for example `<name>`. */
  placeholders?: string[];
  why: string;
  /** The condition a caller must meet before it runs the step, for example the approval of a person. */
  when?: string;
}

/** A word of a next step: a literal word, or a placeholder for the caller to fill (`{ placeholder: 'url' }` is `<url>`). */
export type NextWord = string | { placeholder: string };

export interface StepOptions {
  /** Carried global flags (x-carry) to leave out of this one step, in any spelling, for example `--as`. */
  drop?: string[];
}

export interface FollowUpOptions {
  why: string;
  /** Flags to remove, in any spelling and with their values, for example `--dry-run`. */
  drop?: string[];
  /** Another command path to run the same arguments with, for example 'api mutate'. */
  command?: string;
}

export interface CommandExample {
  command: string;
  description?: string;
}

export interface CommandContext {
  cliName: string;
  /** The command line as given, shell-quoted. For display. */
  invocation: string;
  /**
   * The current command line as a next step: `flags` inserted before a `--` separator, each flag named in `drop`
   * removed, and the command path replaced by `command` when given.
   */
  followUp(flags: NextWord[], options: FollowUpOptions): NextStep;
  /** A next step that runs another command: the CLI name, then `words`. */
  next(words: readonly NextWord[], why: string, options?: StepOptions): NextStep;
  /**
   * A next step that runs the command `command` (a command path of this CLI) with `input` as its input, written with
   * that command's flags so the parser reads `input` back. A `{ placeholder }` value becomes a placeholder word.
   * Throws for an unknown command, or a key or a value its input schema refuses.
   */
  nextFor(command: string, input: Record<string, unknown>, why: string, options?: StepOptions): NextStep;
  cwd: string;
  /** Prompts are allowed. */
  interactive: boolean;
  format: 'text' | 'json';
  /** The run was given --dry-run: a change it plans is not applied. */
  dryRun?: boolean;
  /** The run was given --yes: a change it plans is approved without a prompt. */
  yes: boolean;
  /** The run was given --approve <id>: a change it plans is applied only when its plan has that id. */
  approve?: string;
  /** Values of the CLI's own global flags. */
  globals: Record<string, unknown>;
  /** Use only when `interactive` is true. */
  prompter: Inquirerer;
  signal: AbortSignal;
  /**
   * The stdin given to `run()` (default: the process's). The layer reads it only for `--input -`, to its end, before
   * the command runs; a command that needs a second payload then takes it from another source.
   */
  stdin: Readable;
  stdout: Writable;
  stderr: Writable;
  /**
   * Rows as the text of a read: aligned under `header` when stdout is a terminal; otherwise tab-separated lines with
   * no padding, `header` first, so a reader of piped text knows the columns.
   */
  table(header: string[], rows: string[][]): string;
  /** The environment given to `run()` (default: the process's). */
  env: NodeJS.ProcessEnv;
}

export interface CommandResult<TData = unknown> {
  data: TData;
  /**
   * Human rendering; a default renderer is used when omitted. The text of a read is its answer, on stdout; the text of
   * a change is its receipt, on stderr.
   */
  text?: string;
  /**
   * The identifier of what a change made or changed. The layer prints it bare on stdout when stdout is not a terminal or
   * the run cannot prompt, so `id=$(cli db create x --yes)` works; the receipt shows it on a terminal.
   */
  id?: string;
  /**
   * The read found nothing. When stdout is not a terminal, its text then goes to stderr and stdout gets nothing. A
   * read whose `data` is an empty list is empty without it.
   */
  empty?: boolean;
  next?: NextStep[];
  warnings?: string[];
}

interface CommandShape<TSchema extends InputSchema> {
  /** Space-separated path, for example 'table add'. */
  name: string;
  /** One line. */
  summary: string;
  description?: string;
  /** Each property is a flag. The layer parses the input with it once, so a command gets the parsed value. */
  input?: TSchema;
  /** Property names taken from positional args, in order. The last one, when it is a list, takes every argument left. */
  positionals?: string[];
  output?: z.ZodType;
  examples?: CommandExample[];
  /** Guidance for agents; shown in help and in the manifest. */
  notes?: string[];
  hidden?: boolean;
  /**
   * Command words that are not this command but mean it (`db ls` for `db list`). "Did you mean" suggests the command
   * for them; the layer never runs it by them, and help and the manifest leave them out.
   */
  suggestFor?: string[];
  /** Per input property, flag names that are not its flag but mean it (`password` for `password_stdin`), for "did you mean" only. */
  flagSuggestFor?: Record<string, string[]>;
}

/** A command that changes nothing: the layer runs it at once. */
export interface ReadCommand<TSchema extends InputSchema = InputSchema, TData = unknown> extends CommandShape<TSchema> {
  effect: 'read';
  run(input: z.output<TSchema>, ctx: CommandContext): Promise<CommandResult<TData>> | CommandResult<TData>;
}

/**
 * What a change will do. `plan` is what a person approves: the layer prints it for --dry-run, puts it in
 * `error.details.plan` when the run stops for approval, and shows it before it asks. Any other key is what `apply`
 * needs to make exactly that change, and the layer never prints it.
 */
export interface Planned {
  plan: ConfirmPrompt;
  /**
   * Flags the run that applies this plan must add when it has no terminal, for example `--password-stdin` for a
   * secret a terminal would ask for. The layer adds them to the step it gives after --dry-run and after exit 3.
   */
  needs?: string[];
  /**
   * Set by a command whose destructiveness depends on its input (for example a raw GraphQL deletion mutation),
   * so the approval layer applies the same guard as `effect: 'destructive'`.
   */
  destructive?: boolean;
}

/**
 * A command that changes something. The layer calls `plan`, then decides: --dry-run returns the plan, --approve <id>
 * approves it while it is the plan with that id, and --yes approves any plan. On the person's terminal a write applies
 * at once, and a destructive change, or one made for an agent, asks; anything else stops with exit 3. Only then does it
 * call `apply`.
 */
export interface ChangeCommand<TSchema extends InputSchema = InputSchema, TData = unknown, TPlanned extends Planned = Planned> extends CommandShape<TSchema> {
  effect: 'write' | 'destructive';
  plan(input: z.output<TSchema>, ctx: CommandContext): Promise<TPlanned> | TPlanned;
  apply(input: z.output<TSchema>, planned: TPlanned, ctx: CommandContext): Promise<CommandResult<TData>> | CommandResult<TData>;
}

/**
 * A change that runs at once, with no plan: one the person makes to their own local session (sign in, sign out, choose
 * a context), or one that only narrows what an agent may do. The person typed it, and a script must be able to run it
 * as it is, so the layer refuses --dry-run, needs no --yes, and never asks. Only a write can be one, and a CLI keeps the
 * list of these short and fixed: every other change has a plan.
 */
export interface ImmediateCommand<TSchema extends InputSchema = InputSchema, TData = unknown> extends CommandShape<TSchema> {
  effect: 'write';
  immediate: true;
  run(input: z.output<TSchema>, ctx: CommandContext): Promise<CommandResult<TData>> | CommandResult<TData>;
}

/**
 * A command that speaks a protocol on its stdin and stdout (an MCP server), whose client approves each change it
 * makes, so the layer has no plan to show and refuses --dry-run and --yes. `effect` is the strongest effect its
 * client can reach. The layer writes none of its results, errors or warnings on stdout; they go to stderr in the run's
 * format. Help, --version, --schema and --llms, which a person asks for, still go to stdout.
 */
export interface ServeCommand<TSchema extends InputSchema = InputSchema> extends CommandShape<TSchema> {
  effect: Effect;
  stdout: 'reserved';
  serve(input: z.output<TSchema>, ctx: CommandContext): Promise<CommandResult<unknown>>;
}

/**
 * A command that keeps its own flags: `passthrough` gets every word after the command path, parsed by `parseArgv`, and
 * the layer reads none of them, --help and --schema included, so it has no plan either. Returning no data prints nothing.
 */
export interface PassthroughCommand {
  name: string;
  summary: string;
  description?: string;
  examples?: CommandExample[];
  notes?: string[];
  hidden?: boolean;
  /** Command words that are not this command but mean it, for "did you mean" only. */
  suggestFor?: string[];
  effect: Effect;
  passthrough(argv: Record<string, unknown>, ctx: CommandContext): Promise<CommandResult<unknown> | undefined>;
}

export type CommandDefinition = ReadCommand<any, any> | ChangeCommand<any, any, any> | ImmediateCommand<any, any> | ServeCommand<any> | PassthroughCommand;

/** A run a signal stopped exits 128 plus the signal's number, as a shell reports it: SIGHUP 129, SIGINT 130, SIGTERM 143. */
export const ExitCode = { ok: 0, failure: 1, usage: 2, approvalRequired: 3, signInRequired: 4, hangup: 129, interrupted: 130, terminated: 143 } as const;

/**
 * Every failure code the command layer answers, with one sentence: what it means for the caller, and the kind of
 * step that follows. The layer builds its errors only with these codes, so a new one needs its sentence to compile.
 */
export const COMMAND_ERROR_CODES = {
  'unknown-command': 'No command has these words, so nothing ran: the hint names the nearest one.',
  'unknown-topic': 'No command, group or help topic has this name, so nothing ran: the hint names the nearest one.',
  'unknown-flag': 'The command has no such flag, so nothing ran: the hint names the nearest one.',
  'flag-before-command': 'A flag of the command was typed before its command words, where only global flags read, so nothing ran: the next step moves it after them.',
  'unexpected-argument': 'The command takes fewer arguments, so nothing ran: pass the other values as flags.',
  'missing-input': 'A required value is missing and no prompt could ask, so nothing ran: error.details.missing names the flags.',
  'invalid-input': "A flag, an --input key or a value does not fit the command's schema, so nothing ran: see the command's --schema.",
  'dry-run-unsupported': 'The command changes at once or serves a protocol, so it has no plan and no dry run: run it without --dry-run.',
  'approval-required': 'There is no approval and no prompt can ask, so nothing changed: show error.details.plan to the person, then run the --approve step.',
  'plan-changed': 'The plan is no longer the one the --approve id names, so nothing changed: show the new error.details.plan to the person, then run its --approve step.',
  'person-required': 'Only a person at an interactive terminal may confirm this step (a destructive change, a plan with a high-severity security finding, or second-factor setup): nothing changed; hand the step in meta.next to the person.',
  cancelled: 'The person stopped the command at a prompt (Ctrl-C, the end of the input) or declined the plan, so nothing changed: exit 130.',
  interrupted: 'The run got SIGINT, SIGTERM or SIGHUP (exit 130, 143 or 129). Unless the message says nothing ran or nothing changed, a change may be partly made: check the state before you rerun.',
  failed: 'An unexpected error: the message is its own, and DEBUG=1 adds the stack to error.details.'
} as const satisfies Record<string, string>;

export type CommandErrorCode = keyof typeof COMMAND_ERROR_CODES;

/** `Code` is the code union of whoever throws the error: the layer's `CommandErrorCode`, or a host's own. */
export interface CliErrorInit<Code extends string = string> {
  code: Code;
  message: string;
  cause?: string;
  hint?: string;
  next?: NextStep[];
  retryable?: boolean;
  /**
   * Only a person can take the next step (approve a plan, sign in, type a code), so an agent must stop and ask them.
   * Default: true for exit 3 and 4.
   */
  userActionRequired?: boolean;
  exitCode?: number;
  details?: unknown;
}

// A registered symbol, so that two installed copies of this package recognize each other's errors.
const CLI_ERROR_BRAND = Symbol.for('agentic-kit.CliError');

/** True for a CliError from any copy of this package: the brand plus the shape, never `instanceof`. */
export function isCliError(value: unknown): value is CliError {
  if (typeof value !== 'object' || value === null) return false;
  const error = value as Record<PropertyKey, unknown>;
  return error[CLI_ERROR_BRAND] === true && typeof error.code === 'string' && typeof error.message === 'string' && typeof error.exitCode === 'number';
}

export class CliError<Code extends string = string> extends Error {
  readonly code: Code;
  declare readonly cause?: string;
  readonly hint?: string;
  readonly next?: NextStep[];
  readonly retryable?: boolean;
  readonly userActionRequired?: boolean;
  readonly exitCode: number;
  readonly details?: unknown;

  constructor(init: CliErrorInit<Code>) {
    super(init.message);
    Object.defineProperty(this, CLI_ERROR_BRAND, { value: true });
    this.name = 'CliError';
    this.code = init.code;
    this.cause = init.cause;
    this.hint = init.hint;
    this.next = init.next;
    this.retryable = init.retryable;
    this.exitCode = init.exitCode ?? ExitCode.failure;
    this.userActionRequired = init.userActionRequired ?? (this.exitCode === ExitCode.approvalRequired || this.exitCode === ExitCode.signInRequired || undefined);
    this.details = init.details;
  }
}

/** A section every reference has, which a topic can fill in place of a section of its own. */
export type ReferenceSection = 'EXIT STATUS' | 'ENVIRONMENT' | 'FILES';

/**
 * A page of help that is not a command: `<cli> help <name>` prints it, root help and --llms list it, the manifest
 * carries it, and the reference has it as a section. `body` is Markdown (paragraphs, lists and code, no headings), so
 * it reads the same on a terminal and in the reference.
 */
export interface HelpTopic {
  /** Lower-case words joined by "-", for example "exit-codes"; never the name of a command or of a group. */
  name: string;
  /** One line. */
  summary: string;
  body: string;
  section?: ReferenceSection;
}

export interface CliConfig {
  name: string;
  version: string;
  description?: string;
  commands: CommandDefinition[];
  /** The CLI's own global flags, for example --context. */
  globals?: InputSchema;
  /** Per global flag, flag names that are not its flag but mean it (`profile` for `context`), for "did you mean" only. */
  flagSuggestFor?: Record<string, string[]>;
  /**
   * True when the run acts for an agent of the person (for example `--as`), so every change it makes needs the
   * person's approval: a terminal asks even for an ordinary write, which the person's own run applies at once.
   */
  actsForAgent?(globals: Record<string, unknown>): boolean;
  /**
   * Where a person or an agent starts, one line each: the root help shows them first, before the commands, in place of
   * its line that points agents to --llms, so name --llms in one of them.
   */
  start?: string[];
  /** The agent guidance block of --llms. */
  notes?: string[];
  topics?: HelpTopic[];
  /**
   * Words that are no command but name something the CLI reaches another way, by the first word of what was typed. An
   * unknown command that starts with one answers with its hint and steps in place of "did you mean".
   */
  unknownWords?: Record<string, UnknownWord>;
}

/** What an unknown command that starts with a word of `unknownWords` answers. */
export interface UnknownWord {
  hint: string;
  next(step: (words: readonly NextWord[], why: string, options?: StepOptions) => NextStep): NextStep[];
}

export interface CliIO {
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  /**
   * Ends the process once a signal stopped the run and its answer is written, and with it any work the command left
   * running (default: `process.exit`). An embedder that must keep its process passes its own.
   */
  exit?: (code: number) => void;
}

export interface CommandManifest {
  name: string;
  summary: string;
  description?: string;
  effect: Effect;
  positionals: string[];
  input?: JSONSchema;
  output?: JSONSchema;
  examples: CommandExample[];
  notes: string[];
  /** It keeps its own flags, and has no plan. */
  passthrough?: true;
  /** It changes at once, with no plan, and refuses --dry-run. */
  immediate?: true;
  /** It speaks a protocol on stdout, and has no plan: its client approves each change. */
  stdout?: 'reserved';
}

export interface CliManifest {
  name: string;
  version: string;
  description?: string;
  notes: string[];
  /** Flags every command accepts: the layer's own and the CLI's globals. Each property is a kebab-case flag. */
  globals: JSONSchema;
  commands: CommandManifest[];
  topics: HelpTopic[];
}

export interface Cli {
  run(argv?: string[], io?: CliIO): Promise<number>;
  manifest(): CliManifest;
}

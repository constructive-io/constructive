import type { ConfirmPrompt } from '@agentic-kit/harness';
import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { PassThrough, Writable } from 'stream';
import { z } from 'zod';

import {
  type ChangeCommand,
  CliError,
  COMMAND_ERROR_CODES,
  type CommandContext,
  type CommandDefinition,
  createCli,
  ExitCode,
  type HelpTopic,
  renderReference
} from '../src';

interface Captured {
  stream: Writable;
  text: () => string;
}

function capture(onWrite?: (text: string) => void): Captured {
  let text = '';
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      text += chunk.toString();
      onWrite?.(text);
      callback();
    }
  });
  return { stream, text: () => text };
}

interface RunOptions {
  /** true: stdin, stdout and stderr are terminals; or the streams that are. */
  tty?: boolean | { stdin?: boolean; stdout?: boolean; stderr?: boolean };
  /** Text piped into stdin; without it stdin stays open and silent. */
  stdin?: string;
  env?: NodeJS.ProcessEnv;
  /** In order: when stderr contains the first string, type the second into stdin. */
  answers?: Array<[string, string]>;
  /** The argv as given: no --json is added for a run with no terminal. */
  raw?: boolean;
  /** The width of a stdout that is a terminal. */
  columns?: number;
}

const dir = mkdtempSync(join(tmpdir(), 'agentic-command-'));
writeFileSync(join(dir, 'columns.json'), JSON.stringify([{ name: 'id' }]));
writeFileSync(join(dir, 'input.json'), JSON.stringify({ table_name: 'from-file', rowCount: 4 }));

/** A run with no terminal is a program's: unless the test picks a format, it asks for JSON, as a program does. */
function programArgv(argv: string[], options: RunOptions): string[] {
  if (options.tty || options.raw || argv.some((word) => word === '--json' || word === '--format' || word.startsWith('--format='))) return argv;
  const end = argv.indexOf('--');
  return end === -1 ? [...argv, '--json'] : [...argv.slice(0, end), '--json', ...argv.slice(end)];
}

async function exec(cli: ReturnType<typeof createCli>, given: string[], options: RunOptions = {}) {
  const argv = programArgv(given, options);
  const stdin = new PassThrough();
  const stdout = capture();
  const answers = [...(options.answers ?? [])];
  const stderr = capture((text) => {
    if (answers.length && text.includes(answers[0][0])) {
      const [, keys] = answers.shift();
      setImmediate(() => stdin.write(keys));
    }
  });
  const tty = options.tty === true ? { stdin: true, stdout: true, stderr: true } : options.tty || {};
  if (tty.stdin) Object.assign(stdin, { isTTY: true });
  if (tty.stdout) Object.assign(stdout.stream, { isTTY: true, ...(options.columns ? { columns: options.columns } : {}) });
  if (tty.stderr) Object.assign(stderr.stream, { isTTY: true });
  if (options.stdin !== undefined) stdin.end(options.stdin);
  const exits: number[] = [];
  const code = await cli.run(argv, { stdin, stdout: stdout.stream, stderr: stderr.stream, env: options.env ?? {}, cwd: dir, exit: (ended) => exits.push(ended) });
  return { code, exits, stdout: stdout.text(), stderr: stderr.text(), json: () => JSON.parse(stdout.text()) };
}

const seen: Array<{ input: Record<string, unknown>; ctx: CommandContext }> = [];
const record = (input: Record<string, unknown>, ctx: CommandContext) => {
  seen.push({ input, ctx });
  return { data: input };
};
const lastInput = () => seen[seen.length - 1].input;

const planOf = (what: string): ConfirmPrompt => ({ title: `Change ${what}?`, message: `Change ${what}.`, target: { kind: 'workspace', cwd: dir } });

const tableAdd: CommandDefinition = {
  name: 'table add',
  summary: 'Add a table',
  effect: 'read',
  positionals: ['table_name'],
  input: z.object({
    table_name: z.string().describe('Name of the table'),
    rowCount: z.number().int().default(0).describe('Rows to seed'),
    ratio: z.number().optional(),
    kind: z.enum(['plain', 'audit']).optional().describe('Kind of table'),
    force: z.boolean().optional().describe('Replace an existing table'),
    tags: z.array(z.string()).optional(),
    columns: z.array(z.strictObject({ name: z.string() })).optional(),
    meta: z.record(z.string(), z.unknown()).optional()
  }),
  examples: [{ command: 'demo table add users --kind audit', description: 'Add users' }],
  notes: ['Run demo table list afterwards.'],
  run: record
};

const applied: string[] = [];
const bumped: string[] = [];
// What the target "moving" looks like now: a change to it between two runs changes its plan.
let moving = 'before';

/**
 * A change: its plan names the target, and apply records that it ran. A target named "blocked" cannot be planned, and
 * one named "keyed" needs --from-stdin to be applied where no terminal can ask.
 */
const deploy: ChangeCommand<z.ZodObject<{ target: z.ZodString; from_stdin: z.ZodOptional<z.ZodBoolean> }>, unknown, { plan: ConfirmPrompt; target: string; needs?: string[] }> = {
  name: 'deploy',
  summary: 'Deploy a target',
  effect: 'write',
  positionals: ['target'],
  input: z.object({ target: z.string().describe('What to deploy'), from_stdin: z.boolean().optional().meta({ description: 'Read the key from stdin', 'x-delivery': true }) }),
  plan: ({ target, from_stdin }, ctx) => {
    seen.push({ input: { target }, ctx });
    if (target === 'blocked') throw new CliError({ code: 'not-bound', message: 'There is nothing to deploy here.', hint: 'Bind the directory first.' });
    return { plan: planOf(target === 'moving' ? `moving ${moving}` : target), target, ...(target === 'keyed' && !from_stdin ? { needs: ['--from-stdin'] } : {}) };
  },
  apply: (_input, { target }) => {
    applied.push(target);
    return { data: { deployed: target } };
  }
};

const destroy: ChangeCommand<z.ZodObject<{ target: z.ZodString }>, unknown, { plan: ConfirmPrompt; target: string }> = {
  name: 'destroy',
  summary: 'Destroy a target',
  effect: 'destructive',
  positionals: ['target'],
  input: z.object({ target: z.string().describe('What to destroy') }),
  plan: ({ target }, ctx) => {
    seen.push({ input: { target }, ctx });
    return { plan: planOf(target), target };
  },
  apply: (_input, { target }) => {
    applied.push(target);
    return { data: { destroyed: target } };
  }
};

const cli = createCli({
  name: 'demo',
  version: '1.2.3',
  description: 'Demo CLI.',
  globals: z.object({
    context: z.string().default('local').meta({ description: 'Backend to use', 'x-carry': true }),
    as: z.string().optional().meta({ description: 'Act as this agent', 'x-carry': true })
  }),
  actsForAgent: (globals) => globals.as !== undefined,
  notes: ['Pass --json for machine output.'],
  commands: [
    tableAdd,
    {
      name: 'table list',
      summary: 'List tables',
      effect: 'read',
      run: () => ({
        data: [
          { name: 'users', owner: { id: 1, name: 'ann' }, rows: 3 },
          { name: 'posts', owner: { id: 2, name: 'bob' }, rows: 5 }
        ]
      })
    },
    {
      name: 'status',
      summary: 'Show status',
      effect: 'read',
      run: (_input: Record<string, unknown>, ctx: CommandContext) => ({
        data: { ready: true, owner: { id: 1, name: 'ann' } },
        text: 'All good',
        next: [ctx.next(['table', 'list'], 'See the tables')],
        warnings: ['Low disk']
      })
    },
    {
      name: 'setup',
      summary: 'Set up',
      effect: 'read',
      input: z.object({
        kind: z.enum(['plain', 'audit']).describe('Pick a kind'),
        confirmed: z.boolean().describe('Continue?')
      }),
      run: record
    },
    {
      name: 'login',
      summary: 'Sign in',
      effect: 'read',
      input: z.object({
        email: z.string().describe('Email'),
        org: z.string().describe('Organization')
      }),
      run: (input, ctx) => {
        throw new CliError({
          code: 'signed-out',
          message: `Sign-in failed for ${input.email}.`,
          next: [ctx.next(['login', '--email', String(input.email), '--org', String(input.org)], 'Sign in again')]
        });
      }
    },
    deploy,
    destroy,
    {
      name: 'bump',
      summary: 'Bump a counter at once',
      effect: 'write',
      immediate: true,
      input: z.object({ by: z.number().int().default(1).describe('How much') }),
      run: ({ by }) => {
        bumped.push(String(by));
        return { data: { bumped: by } };
      }
    },
    { name: 'boom', summary: 'Fail', effect: 'read', hidden: true, run: () => { throw new Error('kaput'); } },
    {
      name: 'deny',
      summary: 'Fail with a CliError',
      effect: 'read',
      hidden: true,
      run: () => {
        throw new CliError({ code: 'signed-out', message: 'You are signed out.', hint: 'Run demo login.', retryable: false, exitCode: ExitCode.signInRequired });
      }
    },
    { name: 'server', summary: 'Run the server', effect: 'write', passthrough: async (argv, ctx) => record(argv, ctx) },
    {
      name: 'quiet',
      summary: 'A passthrough that prints its own output',
      effect: 'read',
      hidden: true,
      passthrough: async (input) => (input.undefined ? undefined : { data: undefined })
    },
    {
      name: 'vault',
      summary: 'Store secrets',
      effect: 'write',
      hidden: true,
      positionals: ['label'],
      input: z.object({
        label: z.string(),
        fail: z.boolean().optional()
      }),
      plan: (input: Record<string, unknown>, ctx: CommandContext) => {
        record(input, ctx);
        return { plan: planOf('the vault') };
      },
      apply: (input: Record<string, unknown>, _planned, ctx: CommandContext) => {
        if (input.fail) throw new Error(`vault failed: ${JSON.stringify(input)}`);
        return { data: { stored: true }, id: `vault-${input.label}`, next: [ctx.next(['vault', String(input.label)], 'Store it again')] };
      }
    },
    {
      name: 'ask',
      summary: 'Prompt through ctx.prompter',
      effect: 'read',
      hidden: true,
      run: async (_input: Record<string, unknown>, ctx: CommandContext) => ({
        data: await ctx.prompter.prompt({}, [{ name: 'who', type: 'text', message: 'Who', required: true }])
      })
    },
    {
      name: 'reader',
      summary: 'Read a line from stdin and a variable from the environment',
      effect: 'read',
      hidden: true,
      run: async (_input: Record<string, unknown>, ctx: CommandContext) => {
        let text = '';
        for await (const chunk of ctx.stdin) text += chunk;
        return { data: { line: text.split('\n')[0], token: ctx.env.READER_TOKEN } };
      }
    },
    {
      name: 'pair',
      summary: 'Two positionals',
      effect: 'read',
      hidden: true,
      positionals: ['a', 'b'],
      input: z.object({ a: z.string().optional(), b: z.string().optional() }),
      run: record
    },
    {
      name: 'field',
      summary: 'Optional properties that hosts send as null',
      effect: 'read',
      hidden: true,
      positionals: ['name'],
      input: z.object({
        name: z.string(),
        is_required: z.boolean().optional(),
        label: z.string().default('Untitled'),
        default_value: z.union([z.string(), z.null()]).optional(),
        note: z.string().nullable().optional(),
        rules: z.array(z.strictObject({ kind: z.string(), limit: z.number().int().optional() })).optional()
      }),
      run: record
    },
    {
      name: 'policy',
      summary: 'JSON input with closed objects',
      effect: 'read',
      hidden: true,
      input: z.object({
        policies: z.array(z.strictObject({
          policy_type: z.enum(['AuthzEntityMembership', 'AuthzDirectOwner']),
          permissive: z.boolean().optional(),
          data: z.strictObject({ entity_field: z.string().optional(), membership_type: z.number().int().optional() }).optional()
        })).optional(),
        mode: z.enum(['alpha', 'beta']).optional(),
        vault: z.strictObject({ tier: z.enum(['gold', 'silver']).optional() }).optional()
      }),
      run: record
    },
    {
      name: 'serve',
      summary: 'Speak a protocol on stdout',
      effect: 'write',
      hidden: true,
      stdout: 'reserved',
      serve: async (_input: Record<string, unknown>, ctx: CommandContext) => {
        if (ctx.globals.context === 'nope') throw new CliError({ code: 'context-unknown', message: 'No context is named nope.', exitCode: ExitCode.usage });
        ctx.stdout.write('PROTOCOL\n');
        return { data: { closed: true }, next: [ctx.next(['status'], 'Check')], warnings: ['closed'] };
      }
    },
    {
      name: 'shape',
      summary: 'Every flag kind',
      effect: 'read',
      hidden: true,
      positionals: ['name', 'level', 'paths'],
      input: z.object({
        name: z.string().optional(),
        level: z.number().int().optional(),
        paths: z.array(z.string()).optional(),
        count: z.number().int().optional(),
        ratio: z.number().optional(),
        force: z.boolean().optional(),
        no_force: z.boolean().optional(),
        quiet: z.boolean().default(true),
        kind: z.enum(['plain', 'audit']).optional(),
        size: z.literal([1, 2, 3]).optional(),
        tags: z.array(z.string()).optional(),
        ports: z.array(z.number().int()).optional(),
        meta: z.record(z.string(), z.unknown()).optional(),
        columns: z.array(z.record(z.string(), z.unknown())).optional(),
        anything: z.unknown().optional(),
        nullable: z.string().nullable().optional()
      }),
      run: record
    },
    {
      name: 'proto',
      summary: 'Keys that are also Object.prototype names',
      effect: 'read',
      hidden: true,
      input: z.object({
        constructor: z.string(),
        creds: z.strictObject({ toString: z.string(), user: z.string().optional() }).optional()
      }),
      run: record
    }
  ]
});

beforeEach(() => {
  applied.length = 0;
  bumped.length = 0;
});

describe('command resolution', () => {
  it.each([
    [['table', 'add', 'users'], 0, 'table add'],
    [['--json', 'table', 'add', 'users'], 0, 'table add'],
    [['--yes', 'table', 'add', 'users'], 0, 'table add'],
    [['table', 'list', '--format', 'json'], 0, 'table list']
  ])('%j runs the longest matching command', async (argv, code, command) => {
    const result = await exec(cli, argv);
    expect(result.code).toBe(code);
    expect(result.json().meta.command).toBe(command);
  });

  it.each([
    [['tabel', 'add', 'x'], 'demo --help', ['table add']],
    [['table', 'bogus'], 'demo table --help', []],
    [['stauts'], 'demo --help', ['status']]
  ])('%j is unknown-command, exit 2, with the closest names', async (argv, help, suggestions) => {
    const result = await exec(cli, argv);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('unknown-command');
    expect(error.details.suggestions).toEqual(suggestions);
    expect(meta.next).toEqual([{ command: help, argv: help.split(' '), why: 'List the commands' }]);
  });

  describe('a word the CLI names in unknownWords', () => {
    const worded = createCli({
      name: 'demo',
      version: '1.2.3',
      globals: z.object({ context: z.string().optional().meta({ 'x-carry': true }) }),
      commands: [tableAdd, deploy],
      unknownWords: {
        tabl: { hint: 'A tabl is what this CLI calls a table.', next: (step) => [step(['table', 'add', { placeholder: 'name' }], 'Add one')] }
      }
    });

    it.each([[['tabl']], [['tabl', 'add', 'x', '--help']], [['--context', 'staging', 'tabl']]])('%j is unknown-command, exit 2, with its hint and steps in place of "did you mean"', async (argv) => {
      const result = await exec(worded, argv);
      expect(result.code).toBe(ExitCode.usage);
      const { error, meta } = result.json();
      expect(error).toMatchObject({ code: 'unknown-command', message: '"tabl" is not a demo command.', hint: 'A tabl is what this CLI calls a table.', details: { suggestions: [] } });
      const context = argv.includes('--context') ? ['--context', 'staging'] : [];
      expect(meta.next.map((step: { argv: string[] }) => step.argv)).toEqual([['demo', ...context, 'table', 'add', '<name>']]);
    });

    it('leaves "did you mean" as it was for every other word, and in a group', async () => {
      expect((await exec(worded, ['tabel', 'add', 'x'])).json().error).toMatchObject({ hint: 'Did you mean "table add"?' });
      expect((await exec(worded, ['constructor'])).json().error).toMatchObject({ code: 'unknown-command', hint: 'Run "demo --help" to list the commands.' });
      expect((await exec(worded, ['table', 'tabl'])).json().error).toMatchObject({ hint: 'Run "demo table --help" to list the commands.' });
    });

    it.each(['table', 'deploy'])('refuses %s, a command or a group, as a word', (word) => {
      expect(() => createCli({ name: 'bad', version: '0.0.0', commands: [tableAdd, deploy], unknownWords: { [word]: { hint: 'h', next: () => [] } } })).toThrow('a command or a group');
    });
  });

  it.each([['version', 'Print the version'], ['llms', 'Print the command index']])('"%s" alone is unknown-command, exit 2, naming the root flag it means', async (word, why) => {
    const result = await exec(cli, [word]);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error).toMatchObject({ code: 'unknown-command', hint: `Did you mean "demo --${word}"?`, details: { suggestions: [`--${word}`] } });
    expect(meta.next).toEqual([{ command: `demo --${word}`, argv: ['demo', `--${word}`], why }]);
  });

  it('prints the help of a group named alone', async () => {
    const result = await exec(cli, ['table']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('demo table <command> [flags]');
    expect(result.stdout).toContain('table add');
    expect(result.stdout).toContain('table list');
    expect(result.stdout).not.toContain('status');
  });
});

describe('flags and values', () => {
  it.each([
    [['--row-count', '5']],
    [['--row_count', '5']],
    [['--rowCount', '5']],
    [['--row-count=5']]
  ])('%j sets the property rowCount', async (flag) => {
    const result = await exec(cli, ['table', 'add', 't', ...flag]);
    expect(result.code).toBe(0);
    expect(lastInput().rowCount).toBe(5);
  });

  it.each(['--table-name', '--table_name', '--tableName'])('%s sets the property table_name', async (flag) => {
    const result = await exec(cli, ['table', 'add', flag, 'orders']);
    expect(result.code).toBe(0);
    expect(lastInput().table_name).toBe('orders');
  });

  it.each([
    [['--ratio', '0.5'], { ratio: 0.5 }],
    [['--ratio', '-2'], { ratio: -2 }],
    [['--kind', 'audit'], { kind: 'audit' }],
    [['--force'], { force: true }],
    [['--no-force'], { force: false }],
    [['--force=false'], { force: false }],
    [['--tags', 'a', '--tags', 'b'], { tags: ['a', 'b'] }],
    [['--tags', '["a","b"]'], { tags: ['a', 'b'] }],
    [['--columns', '[{"name":"id"}]'], { columns: [{ name: 'id' }] }],
    [['--columns', '@columns.json'], { columns: [{ name: 'id' }] }],
    [['--meta', '{"a":[1]}'], { meta: { a: [1] } }],
    [[], { rowCount: 0 }]
  ])('%j is coerced by the schema', async (flags, expected) => {
    const result = await exec(cli, ['table', 'add', 't', ...flags]);
    expect(result.code).toBe(0);
    expect(lastInput()).toMatchObject({ table_name: 't', ...expected });
  });

  it('does not let a boolean flag swallow the positional after it', async () => {
    const result = await exec(cli, ['table', 'add', '--force', 'users']);
    expect(result.code).toBe(0);
    expect(lastInput()).toMatchObject({ table_name: 'users', force: true });
  });

  it.each([
    [['--row-count', '1.5'], '--row-count', 'integer'],
    [['--row-count', 'abc'], '--row-count', 'integer'],
    [['--ratio'], '--ratio', 'needs a value'],
    [['--kind', 'bogus'], '--kind', 'plain, audit'],
    [['--force=maybe'], '--force', 'true or false'],
    [['--columns', '[{}]'], '--columns', 'required key "name"'],
    [['--columns', '@missing.json'], '--columns', 'could not read'],
    [['--meta', 'not-json'], '--meta', 'not valid JSON'],
    [['--row-count', '1', '--row-count', '2'], '--row-count', 'given 2 times'],
    [['--row-count', '0x10'], '--row-count', 'decimal'],
    [['--row-count', '9007199254740993'], '--row-count', 'safe integer'],
    [['--ratio', '0x10'], '--ratio', 'decimal'],
    [['--ratio', '9007199254740993'], '--ratio', 'safe integer'],
    [['--table-name', 'u'], '--table-name', 'given twice']
  ])('%j is invalid-input, exit 2, naming the flag', async (flags, flag, text) => {
    const result = await exec(cli, ['table', 'add', 't', ...flags]);
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.details.flag).toBe(flag);
    expect(error.message).toContain(text);
  });

  it.each([
    [['table', 'add', 't', '--tabel-name', 'x'], ['--table-name']],
    [['table', 'add', 't', '--rowcount', '1'], ['--row-count']],
    [['table', 'add', 't', '--bogus'], []],
    [['table', 'add', 't', '-x'], []],
    [['table', 'add', 't', '--no-kind'], []],
    [['--bogus'], []]
  ])('%j is unknown-flag, exit 2, with the closest flags', async (argv, suggestions) => {
    const result = await exec(cli, argv);
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('unknown-flag');
    expect(error.details.suggestions).toEqual(suggestions);
  });

  it('gives an extra positional unexpected-argument, exit 2', async () => {
    const result = await exec(cli, ['table', 'add', 't', 'extra']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.json().error.code).toBe('unexpected-argument');
  });

  it('says a list flag takes one value each time when a word after its value is one too many', async () => {
    const { error, meta } = (await exec(cli, ['table', 'add', 't', '--tags', 'a', 'b', 'c'])).json();
    expect(error).toMatchObject({ code: 'unexpected-argument', message: '"demo table add" takes 1 argument (table_name), so argument 2 is one too many.', details: { argument: 2, flag: '--tags' } });
    expect(error.hint).toBe('--tags takes one value each time, so the words after its value were read as arguments. Give each value its own --tags.');
    expect(meta.next[0].argv).toEqual(['demo', 'table', 'add', 't', '--tags', 'a', '--tags', 'b', '--tags', 'c', '--json']);
    const plain = (await exec(cli, ['table', 'add', 't', '--kind', 'audit', 'extra'])).json();
    expect(plain.error.hint).toBe('Pass other values as flags. Run "demo table add --help" to list them.');
    expect(plain.meta.next[0].argv).toEqual(['demo', 'table', 'add', '--help']);
  });

  it('gives every argument left to a last positional that is a list', async () => {
    const result = await exec(cli, ['shape', 'users', '3', 'a', 'b', 'c']);
    expect(result.code).toBe(0);
    expect(lastInput()).toMatchObject({ name: 'users', level: 3, paths: ['a', 'b', 'c'] });
  });
});

describe('--input', () => {
  it.each([
    [['--input', '{"table_name":"t","rowCount":2}'], undefined, { table_name: 't', rowCount: 2 }],
    [['--input', '{"tableName":"t"}'], undefined, { table_name: 't' }],
    [['--input', '@input.json'], undefined, { table_name: 'from-file', rowCount: 4 }],
    [['--input', '-'], '{"table_name":"piped","kind":"audit"}', { table_name: 'piped', kind: 'audit' }],
    [['--input', '{"table_name":"t","rowCount":2}', '--row-count', '9'], undefined, { table_name: 't', rowCount: 9 }],
    [['override', '--input', '{"table_name":"t"}'], undefined, { table_name: 'override' }]
  ])('%j supplies the whole input, and flags override it', async (flags, stdin, expected) => {
    const result = await exec(cli, ['table', 'add', ...flags], { stdin });
    expect(result.code).toBe(0);
    expect(lastInput()).toMatchObject(expected);
  });

  it.each([
    [['--input', '{"tabel_name":"t"}'], 'unknown key "tabel_name"'],
    [['--input', '[1]'], 'must be a JSON object'],
    [['--input', '{"table_name":"t","rowCount":"2"}'], 'at rowCount, expected number'],
    [['--input', '{"table_name":"t","rowCount":9007199254740993}'], 'at rowCount, '],
    [['--input', '{"table_name":'], 'not valid JSON']
  ])('%j is invalid-input', async (flags, text) => {
    const result = await exec(cli, ['table', 'add', ...flags]);
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.message).toContain(text);
  });
});

describe('missing input', () => {
  it.each([
    [{ tty: false }, [], 'the JSON format (--json)'],
    [{ tty: true, env: { CI: '1' } }, [], 'CI'],
    [{ tty: true }, ['--no-input'], '--no-input'],
    [{ tty: true }, ['--tty=false'], '--tty=false'],
    [{ tty: true }, ['--no-tty'], '--tty=false']
  ])('%j %j gives missing-input, exit 2, without waiting on stdin', async (options, flags, reason) => {
    const result = await exec(cli, ['login', '--json', ...flags], options);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('missing-input');
    expect(error.details.missing).toEqual(['--email', '--org']);
    expect(error.cause).toContain(reason);
    expect(meta.next[0]).toMatchObject({ argv: ['demo', 'login', '--email', '<email>', '--org', '<org>', '--json', ...flags], placeholders: ['<email>', '<org>'] });
    expect(meta.next[1]).toEqual({ command: 'demo login --schema', argv: ['demo', 'login', '--schema'], why: 'See every input property' });
  });

  it('prompts with a text prompt when interactive', async () => {
    const result = await exec(cli, ['table', 'add'], { tty: true, answers: [['Name of the table', 'users\n']] });
    expect(result.code).toBe(0);
    expect(lastInput().table_name).toBe('users');
  });

  it('prompts with a list for an enum and a confirm for a boolean', async () => {
    const result = await exec(cli, ['setup'], {
      tty: true,
      answers: [['audit', '\u001b[B'], ['> audit', '\r'], ['Continue?', 'y\n']]
    });
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual({ kind: 'audit', confirmed: true });
  });
});

describe('output', () => {
  it('prints one success envelope and nothing on stderr in JSON mode', async () => {
    const result = await exec(cli, ['status', '--json']);
    expect(result.code).toBe(0);
    expect(result.json()).toEqual({
      ok: true,
      data: { ready: true, owner: { id: 1, name: 'ann' } },
      meta: { command: 'status', next: [{ command: 'demo table list', argv: ['demo', 'table', 'list'], why: 'See the tables' }], warnings: ['Low disk'] }
    });
    expect(result.stderr).toBe('');
  });

  it('renders data with the default renderer when the command gives no text', async () => {
    const result = await exec(cli, ['table', 'list'], { tty: true });
    expect(result.stdout.trimEnd().split('\n').map((line) => line.split(/ {2,}/))).toEqual([
      ['NAME', 'OWNER', 'ROWS'],
      ['users', '{"id":1,"name":"ann"}', '3'],
      ['posts', '{"id":2,"name":"bob"}', '5']
    ]);
  });

  it.each([
    [['table', 'list', '--fields', 'name,owner.name'], [{ name: 'users', owner: { name: 'ann' } }, { name: 'posts', owner: { name: 'bob' } }]],
    [['status', '--fields', 'owner.id,ready'], { owner: { id: 1 }, ready: true }]
  ])('%j keeps only the given paths of data', async (argv, data) => {
    const result = await exec(cli, [...argv, '--json']);
    expect(result.json().data).toEqual(data);
  });

  it.each([
    [['status', '--fields', 'missing'], ['missing']],
    [['table', 'list', '--fields', 'name,nope'], ['nope']],
    [['status', '--fields', 'owner.nope,ready'], ['owner.nope']],
    [['status', '--fields', 'constructor'], ['constructor']]
  ])('%j is invalid-input when a path of a read matches nothing', async (argv, unmatched) => {
    const result = await exec(cli, [...argv, '--json']);
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.details.unmatched).toEqual(unmatched);
  });

  it('warns, and keeps the exit code, when a path matches nothing after a change', async () => {
    const result = await exec(cli, ['vault', 'l', '--fields', 'stored,nope', '--yes', '--json']);
    expect(result.code).toBe(0);
    const { ok, data, meta } = result.json();
    expect({ ok, data }).toEqual({ ok: true, data: { stored: true } });
    expect(meta.warnings).toEqual([expect.stringContaining('--fields "nope" matched nothing in the data of "vault"')]);
  });

  it.each([
    [['deny'], ExitCode.signInRequired, { code: 'signed-out', message: 'You are signed out.', hint: 'Run demo login.', retryable: false, userActionRequired: true }],
    [['boom'], ExitCode.failure, { code: 'failed', message: 'kaput', hint: 'Rerun with DEBUG=1 to see the stack trace.' }]
  ])('%j prints one error envelope with exit %i', async (argv, code, error) => {
    const result = await exec(cli, [...argv, '--json']);
    expect(result.code).toBe(code);
    expect(result.json()).toEqual({ ok: false, error, meta: { command: argv[0] } });
    expect(result.stderr).toBe('');
  });

  it('includes the stack of an unexpected error only with DEBUG', async () => {
    const result = await exec(cli, ['boom', '--json'], { env: { DEBUG: '1' } });
    expect(result.json().error.details.stack).toContain('kaput');
  });

  it('prints an error on stderr in text mode', async () => {
    const result = await exec(cli, ['deny'], { tty: true });
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('Error (signed-out): You are signed out.\nHint: Run demo login.\n');
  });

  it('passes the context flags to the command', async () => {
    await exec(cli, ['table', 'add', 't', '--dry-run', '--yes', '--cwd', 'sub', '--context', 'prod', '--json']);
    const { ctx } = seen[seen.length - 1];
    expect(ctx).toMatchObject({ cliName: 'demo', yes: true, cwd: resolve(dir, 'sub'), format: 'json', interactive: false, globals: { context: 'prod' } });
  });
});

describe('help, --schema and --llms', () => {
  it.each([[['--help']], [['-h']], [[]]])('%j prints the root help, which points agents to --llms', async (argv) => {
    const result = await exec(cli, argv);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Usage:\n  demo <command> [flags]');
    expect(result.stdout).toContain('Agents: run "demo --llms" for the command index and the notes for agents.');
    expect(result.stdout).toContain('--context <string>');
    expect(result.stdout).toContain('--no-input');
    expect(result.stdout).not.toContain('boom');
  });

  it('puts where to start before the commands, so a reader who stops early has it: the --llms line, or the start lines of the CLI', async () => {
    const before = (help: string, line: string) => help.indexOf(line) >= 0 && help.indexOf(line) < help.indexOf('Commands:');
    expect(before((await exec(cli, ['--help'])).stdout, 'Start here:\n  Agents: run "demo --llms" for the command index and the notes for agents.')).toBe(true);
    const started = createCli({ name: 'demo', version: '1.2.3', commands: [tableAdd], start: ['Run "demo status" first.', 'Run "demo --llms" for the index.'] });
    const help = (await exec(started, ['--help'])).stdout;
    expect(before(help, 'Start here:\n  Run "demo status" first.\n  Run "demo --llms" for the index.\n')).toBe(true);
    expect(help).not.toContain('Agents: run');
  });

  it('prints the command help with usage, flags, examples and notes', async () => {
    const result = await exec(cli, ['table', 'add', '--help']);
    expect(result.code).toBe(0);
    const help = result.stdout;
    expect(help).toContain('demo table add: Add a table\nEffect: read');
    expect(help).toContain('demo table add <table-name> [flags]');
    expect(help).toMatch(/--table-name <string> +Name of the table \(required, or argument 1\)/);
    expect(help).toMatch(/--row-count <integer> +Rows to seed \(default: 0\)/);
    expect(help).toMatch(/--kind <plain\|audit> +Kind of table/);
    expect(help).toMatch(/--tags <string>\.\.\. +\(repeatable\)/);
    expect(help).toContain('demo table add users --kind audit\n      Add users');
    expect(help).toContain('Notes:\n  - Run demo table list afterwards.');
    expect(help).not.toContain('default-secret');
    expect(help).not.toContain('s3cret-example');
  });

  it('prints the command schema, made from zod', async () => {
    const result = await exec(cli, ['table', 'add', '--schema']);
    const schema = result.json();
    expect(Object.keys(schema)).toEqual(['name', 'summary', 'effect', 'positionals', 'input']);
    expect(schema).toMatchObject({ name: 'table add', effect: 'read', positionals: ['table_name'] });
    expect(schema.input.properties.rowCount.default).toBe(0);
    const expected = z.toJSONSchema(tableAdd.input, { io: 'input' }) as Record<string, unknown>;
    delete expected.$schema;
    expect(schema.input).toEqual(expected);
  });

  it('prints a Markdown index with --llms', async () => {
    const result = await exec(cli, ['--llms'], { raw: true });
    expect(result.stdout).toContain('# demo\n');
    expect(result.stdout).toContain('- `demo table add <table-name>` (read): Add a table\n');
    expect(result.stdout).toContain('- `demo deploy <target>` (write): Deploy a target\n');
    expect(result.stdout).toContain('- `demo destroy <target>` (destructive): Destroy a target\n');
    expect(result.stdout).toContain('## Notes\n\n- Pass --json for machine output.\n');
    expect(result.stdout).not.toContain('boom');
  });

  it('prints the full manifest with --llms --json', async () => {
    const manifest = (await exec(cli, ['--llms', '--json'])).json();
    expect(manifest).toEqual(JSON.parse(JSON.stringify(cli.manifest())));
    expect(manifest.commands.map((command: { name: string }) => command.name)).toEqual(['table add', 'table list', 'status', 'setup', 'login', 'deploy', 'destroy', 'bump', 'server', 'help']);
    const add = manifest.commands[0];
    expect(Object.keys(add)).toEqual(['name', 'summary', 'effect', 'positionals', 'input', 'examples', 'notes']);
    expect(add.examples).toEqual([{ command: 'demo table add users --kind audit', description: 'Add users' }]);
    expect(manifest.commands[6]).toMatchObject({ name: 'destroy', effect: 'destructive' });
    expect(manifest.commands[7]).toMatchObject({ name: 'bump', effect: 'write', immediate: true });
    expect(manifest.commands[8]).toMatchObject({ name: 'server', effect: 'write', passthrough: true });
    expect(Object.keys(manifest.globals.properties)).toEqual(expect.arrayContaining(['context', 'json', 'input', 'no_input']));
  });
});

describe('help topics and the help command', () => {
  const topics: HelpTopic[] = [
    { name: 'output', summary: 'What a command prints', body: 'Without a terminal, a command prints one JSON envelope.\n\n- `--json` asks for it on a terminal too.' },
    { name: 'exit-codes', summary: 'What each exit code means', body: '- `0`: Done.\n- `2`: Bad input.', section: 'EXIT STATUS' },
    { name: 'environment', summary: 'The variables the CLI reads', body: '- `DEMO_HOME`: where it keeps its files.', section: 'ENVIRONMENT' },
    { name: 'files', summary: 'The files the CLI writes', body: '- `~/.demo/`: the store.', section: 'FILES' }
  ];
  const guide = createCli({
    name: 'demo',
    version: '1.2.3',
    description: 'Demo CLI.',
    notes: ['Pass --json for machine output.'],
    topics,
    commands: [tableAdd, { name: 'table list', summary: 'List tables', effect: 'read', run: () => ({ data: [] }) }, deploy]
  });

  it.each([
    [['help'], ['--help'], { kind: 'cli', name: 'demo' }],
    [['help', 'table', 'add'], ['table', 'add', '--help'], { kind: 'command', name: 'table add' }],
    [['help', 'table'], ['table', '--help'], { kind: 'group', name: 'table' }]
  ])('%j prints the page that %j prints', async (argv, same, page) => {
    const expected = (await exec(guide, same)).stdout;
    const text = await exec(guide, argv, { tty: true });
    expect(text.code).toBe(0);
    expect(text.stdout).toBe(expected);
    expect((await exec(guide, argv)).json().data).toEqual({ ...page, text: expected });
  });

  it('prints a topic: its summary, then its body', async () => {
    const result = await exec(guide, ['help', 'output'], { tty: true });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('What a command prints\n\nWithout a terminal, a command prints one JSON envelope.\n\n- --json asks for it on a terminal too.\n');
    expect((await exec(guide, ['help', 'output'])).json().data).toEqual({ kind: 'topic', name: 'output', text: result.stdout });
  });

  it.each([
    [['help', 'outptu'], ['output']],
    [['help', 'tabel', 'ad'], ['table add']],
    [['help', 'tabel'], ['table']],
    [['help', 'nothing', 'like', 'it'], []]
  ])('%j is unknown-topic, exit 2, with the nearest command or topic', async (argv, suggestions) => {
    const result = await exec(guide, argv);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('unknown-topic');
    expect(error.details.suggestions).toEqual(suggestions);
    expect(meta.next).toEqual([{ command: 'demo help', argv: ['demo', 'help'], why: 'List the commands and the help topics' }]);
  });

  it('lists the topics in the root help, in --llms and in the manifest, and help takes words', async () => {
    const root = (await exec(guide, ['--help'])).stdout;
    expect(root).toMatch(/Help topics:\n {2}output +What a command prints\n/);
    expect(root).toContain('Run "demo help <topic>" to read one.');
    expect(root).toMatch(/\n {2}help +Show the help of a command or topic\n/);
    expect((await exec(guide, ['help', '--help'])).stdout).toContain('demo help [name...] [flags]');
    const llms = (await exec(guide, ['--llms'], { raw: true })).stdout;
    expect(llms).toContain('## Help topics\n\n');
    expect(llms).toContain('- `demo help output`: What a command prints\n');
    expect(guide.manifest().topics).toEqual(topics);
  });

  it('renders the manifest as one Markdown reference, with every command and every topic', () => {
    const reference = renderReference(guide.manifest());
    expect(reference.startsWith('# demo(1) -- Demo CLI.\n')).toBe(true);
    expect(reference.match(/^## .+$/gm)).toEqual([
      '## SYNOPSIS',
      '## DESCRIPTION',
      '## GLOBAL FLAGS',
      '## COMMANDS',
      '## OUTPUT',
      '## EXIT STATUS',
      '## ENVIRONMENT',
      '## FILES',
      '## SEE ALSO'
    ]);
    expect(reference.match(/^### .+$/gm)).toEqual(['### table add', '### table list', '### deploy', '### help']);
    for (const topic of topics) expect(reference).toContain(topic.body);
    expect(reference).toContain('`demo table add <table-name> [flags]`');
    expect(reference).toMatch(/- `--table-name <string>`: Name of the table \(required, or argument 1\)\n/);
    expect(reference).toContain('- `-y, --yes`: Approve the plan without a prompt\n');
    expect(reference).toContain('demo table add users --kind audit');
    expect(reference).toContain('- Pass --json for machine output.\n');
    expect(reference).not.toContain('default-secret');
    expect(reference).not.toContain('s3cret-example');
  });

  it.each([
    [{ topics: [{ name: 'table', summary: 's', body: 'b' }] }, 'the name of a command or a group'],
    [{ topics: [{ name: 'deploy', summary: 's', body: 'b' }] }, 'the name of a command or a group'],
    [{ topics: [{ name: 'Exit Codes', summary: 's', body: 'b' }] }, 'invalid name'],
    [{ topics: [{ name: 'a', summary: 's', body: 'b' }, { name: 'a', summary: 's', body: 'b' }] }, 'defined twice'],
    [{ topics: [{ name: 'a', summary: 's', body: 'Intro.\n\n## Part' }] }, 'no headings'],
    [{ commands: [{ name: 'help', summary: 'h', effect: 'read', run: () => ({ data: null }) } as CommandDefinition] }, 'built into the command layer']
  ])('refuses the definition %#', (overrides, text) => {
    expect(() => createCli({ name: 'bad', version: '0.0.0', commands: [tableAdd, deploy], ...overrides })).toThrow(text);
  });
});

describe('ctx.invocation', () => {
  it.each([
    [['table', 'add', 'users', '--row-count', '5', '--json'], 'demo table add users --row-count 5 --json'],
    [['--json', 'table', 'add', 'users'], 'demo --json table add users'],
    [['table', 'add', "it's here", '--meta', '{"a": 1}', '--tags', '', '--json'], `demo table add 'it'\\''s here' --meta '{"a": 1}' --tags '' --json`],
    [['table', 'add', '--input', '{ "table_name": "t" }', '--json'], `demo table add --input '{ "table_name": "t" }' --json`],
    [['server', 'extra', '--port', '5555'], 'demo server extra --port 5555']
  ])('%j is %s', async (argv, invocation) => {
    const result = await exec(cli, argv, { raw: true });
    expect(result.code).toBe(0);
    expect(seen[seen.length - 1].ctx.invocation).toBe(invocation);
  });
});

describe('passthrough commands', () => {
  it('keeps flags before the command out of its arguments', async () => {
    const result = await exec(cli, ['--cwd', 'sub', 'server', 'extra', '--json']);
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual({ _: ['extra'], json: true });
  });

  it('get every token after the command path, parsed by parseArgv', async () => {
    const result = await exec(cli, ['server', 'extra', '--port', '5555', '--help', '-x', '--json']);
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual({ _: ['extra'], port: 5555, help: true, x: true, json: true });
    expect(result.json().ok).toBe(true);
  });

  it.each([
    [['server', '--format', 'yaml'], { _: [], format: 'yaml' }],
    [['server', '--cwd'], { _: [], cwd: true }],
    [['server', '--context', 'a', '--context', 'b'], { _: [], context: ['a', 'b'] }],
    [['server', '--dry-run'], { _: [], 'dry-run': true }]
  ])('%j is not validated by the layer, and has no plan', async (argv, input) => {
    const result = await exec(cli, argv, { raw: true });
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual(input);
  });

  it.each([[['quiet', '--json']], [['quiet', '--undefined', '--json']]])('%j prints nothing when the command returns nothing', async (argv) => {
    const result = await exec(cli, argv);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('');
  });
});

describe('a CliError from a second copy of the package', () => {
  it('keeps its code, exit code and next', async () => {
    let Other: typeof CliError;
    jest.isolateModules(() => {
      Other = require('../src/types').CliError;
    });
    expect(Other).not.toBe(CliError);
    const copy = createCli({
      name: 'x',
      version: '1',
      commands: [{
        name: 'go',
        summary: 'Go',
        effect: 'read',
        run: () => {
          throw new Other({
            code: 'approval-required',
            message: 'needs approval',
            exitCode: ExitCode.approvalRequired,
            next: [{ command: 'x go --yes', argv: ['x', 'go', '--yes'], why: 'Approve' }]
          });
        }
      }]
    });
    const result = await exec(copy, ['go', '--json']);
    expect(result.code).toBe(ExitCode.approvalRequired);
    expect(result.json()).toEqual({ ok: false, error: { code: 'approval-required', message: 'needs approval', userActionRequired: true }, meta: { command: 'go', next: [{ command: 'x go --yes', argv: ['x', 'go', '--yes'], why: 'Approve' }] } });
  });
});

describe('schemas without one plain type', () => {
  const loose = () => createCli({
    name: 'x',
    version: '1',
    commands: [{
      name: 'loose',
      summary: 'Loose',
      effect: 'read',
      input: z.object({
        default_value: z.union([z.string(), z.null()]).optional().describe('A default'),
        level: z.union([z.null(), z.number().int()]).optional(),
        mode: z.enum(['a', 'b']).nullable().optional(),
        anything: z.unknown().optional(),
        either: z.union([z.string(), z.number()]).optional()
      }),
      run: record
    }]
  });

  it('do not stop the CLI at start-up', () => {
    expect(loose).not.toThrow();
  });

  it.each([
    [['--default-value', 'abc'], { default_value: 'abc' }],
    [['--level', '3'], { level: 3 }],
    [['--mode', 'b'], { mode: 'b' }],
    [['--anything', '{"a":[1]}'], { anything: { a: [1] } }],
    [['--anything', '@columns.json'], { anything: [{ name: 'id' }] }],
    [['--either', '5'], { either: 5 }],
    [['--either', '"five"'], { either: 'five' }]
  ])('%j reads a nullable scalar as the scalar and any other schema as JSON', async (flags, expected) => {
    const result = await exec(loose(), ['loose', ...flags, '--json']);
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual(expected);
  });
});

describe('layer prompts', () => {
  it.each([
    ['a text prompt', ['table', 'add'], { tty: true, answers: [['Name of the table', 'users\n']] }, 0],
    ['a list and a confirm', ['setup'], { tty: true, answers: [['audit', '\u001b[B'], ['> audit', '\r'], ['Continue?', 'y\n']] }, 0],
    ['the approval of a change', ['destroy', 'web'], { tty: true, answers: [['(y/n)', 'y\n']] }, 0],
    ['ctx.prompter without a terminal', ['ask', '--json'], {}, ExitCode.failure]
  ] as Array<[string, string[], RunOptions, number]>)('never reset the terminal: %s', async (_name, argv, options, code) => {
    const result = await exec(cli, argv, options);
    expect(result.code).toBe(code);
    expect(result.stderr).not.toContain('\x1bc');
  });
});

describe('ctx.stdin and ctx.env', () => {
  it('come from the io given to run()', async () => {
    const result = await exec(cli, ['reader', '--json'], { stdin: 'from-stdin\nrest', env: { READER_TOKEN: 'from-env' } });
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ line: 'from-stdin', token: 'from-env' });
  });
});

describe('ctx.next', () => {
  const contextOf = async () => {
    expect((await exec(cli, ['pair', 'one'])).code).toBe(0);
    return seen[seen.length - 1].ctx;
  };

  it('gives the exact words as argv and the same line quoted for POSIX shells', async () => {
    const ctx = await contextOf();
    const words = ['api', 'describe', 'Database', '--endpoint', 'https://api.example.com/graphql', 'a=b', 'x@y.z', '-1'];
    expect(ctx.next(words, 'Describe it')).toEqual({
      command: 'demo api describe Database --endpoint https://api.example.com/graphql a=b x@y.z -1',
      argv: ['demo', ...words],
      why: 'Describe it'
    });
  });

  it.each([
    ['a b', "'a b'"],
    ["it's", `'it'\\''s'`],
    ['"q"', `'"q"'`],
    ['a;b', "'a;b'"],
    ['$HOME', "'$HOME'"],
    ['`id`', "'`id`'"],
    ['a\nb', "'a\nb'"],
    ['', "''"],
    ['a|b&c', "'a|b&c'"],
    ['*', "'*'"],
    ['~', "'~'"],
    ['#c', "'#c'"],
    ['a\\b', "'a\\b'"],
    ['{a,b}', "'{a,b}'"],
    ['é', "'é'"],
    ['=name', "'=name'"],
    ['<name>', "'<name>'"]
  ])('quotes %j as one shell word and keeps it as is in argv', async (word, quoted) => {
    const ctx = await contextOf();
    const step = ctx.next(['api', 'describe', word], 'Describe it');
    expect(step.command).toBe(`demo api describe ${quoted}`);
    expect(step.argv).toEqual(['demo', 'api', 'describe', word]);
    expect(step.placeholders).toBeUndefined();
  });

  it('gives back the same words when a POSIX shell reads the line', async () => {
    const ctx = await contextOf();
    const words = ['Database', 'a b', "it's", '"q"', 'a;b', '$HOME', '`echo pwned`', '$(echo pwned)', 'a\nb', '', 'x|y', '*', '~', '#c', 'a\\b', '!', '{a,b}', 'é ✓', '-x', 'a=b', '=x'];
    const { command } = ctx.next(words, 'Run it');
    const output = execFileSync('/bin/sh', ['-c', `printf '%s\\0' ${command.slice('demo '.length)}`]).toString('utf8');
    expect(output.split('\0').slice(0, -1)).toEqual(words);
  });

  it('names each placeholder a caller must replace', async () => {
    const ctx = await contextOf();
    expect(ctx.next(['context', 'add', { placeholder: 'url' }, '--name', { placeholder: 'name' }], 'Add a context')).toEqual({
      command: 'demo context add <url> --name <name>',
      argv: ['demo', 'context', 'add', '<url>', '--name', '<name>'],
      placeholders: ['<url>', '<name>'],
      why: 'Add a context'
    });
  });
});

describe('ctx.nextFor', () => {
  const contextOf = async () => {
    expect((await exec(cli, ['pair', 'one'])).code).toBe(0);
    return seen[seen.length - 1].ctx;
  };
  const hostile = ['a b', "it's", '"q"', 'a;b', '$HOME', '`echo pwned`', '$(echo pwned)', 'a\nb', '', 'x|y', '*', '~', '#c', 'a\\b', '!', '{a,b}', 'é ✓', '=x', '<name>'];
  const inputs: Record<string, unknown>[] = [
    { name: 'users' },
    { name: 'users', level: 3, paths: ['a', 'b c'], count: 5, ratio: -0.5, force: true, quiet: false, kind: 'audit', size: 2 },
    { name: 'u', level: -2, paths: [], tags: ['x', '--y', '[z', '-w'], ports: [80, -1], meta: { a: [1], b: null }, columns: [{ n: 1 }], anything: 'free text' },
    { name: '-dash', level: 1, paths: ['p'] },
    { name: '--double', force: false, quiet: true },
    { force: false, no_force: true },
    { paths: ['only-a-later-positional'], ratio: 1e21, tags: [] },
    { nullable: null, anything: null, meta: {} },
    { nullable: 'set', anything: [1, 'two', { three: 3 }] },
    { name: hostile[0], tags: hostile, paths: hostile, anything: hostile },
    ...hostile.map((word) => ({ name: word, kind: 'plain' }))
  ];

  it.each(inputs.map((input, index) => [index, input] as const))(
    'input %i parses back from its next step, beside the carried flags, and a POSIX shell reads the line as its argv',
    async (_index, input) => {
      expect((await exec(cli, ['--as', 'bot', '--context', 'staging', 'pair', 'one', '--cwd', 'sub'])).code).toBe(0);
      const step = seen[seen.length - 1].ctx.nextFor('shape', input, 'Shape it', { drop: ['--as'] });
      expect(step.argv.slice(0, 6)).toEqual(['demo', '--context', 'staging', '--cwd', 'sub', 'shape']);
      expect(step.placeholders).toBeUndefined();
      const result = await exec(cli, [...step.argv.slice(1), '--json']);
      expect(result.code).toBe(0);
      expect(lastInput()).toEqual({ quiet: true, ...input });
      expect(seen[seen.length - 1].ctx).toMatchObject({ globals: { context: 'staging' }, cwd: resolve(dir, 'sub') });
      expect(seen[seen.length - 1].ctx.globals.as).toBeUndefined();
      const words = execFileSync('/bin/sh', ['-c', `printf '%s\\0' ${step.command.slice('demo '.length)}`]).toString('utf8');
      expect(words.split('\0').slice(0, -1)).toEqual(step.argv.slice(1));
    }
  );

  it('renders positionals as bare words in order, then flags in the spelling the parser reads', async () => {
    const ctx = await contextOf();
    expect(ctx.nextFor('shape', { kind: 'audit', name: 'users', level: 3, force: false, tags: ['a', 'b'] }, 'Shape it')).toEqual({
      command: 'demo shape users 3 --kind audit --force=false --tags a --tags b',
      argv: ['demo', 'shape', 'users', '3', '--kind', 'audit', '--force=false', '--tags', 'a', '--tags', 'b'],
      why: 'Shape it'
    });
  });

  it('turns a placeholder value into a placeholder word', async () => {
    const ctx = await contextOf();
    const step = ctx.nextFor('shape', { name: { placeholder: 'name' }, count: 3 }, 'Shape it');
    expect(step).toEqual({
      command: 'demo shape <name> --count 3',
      argv: ['demo', 'shape', '<name>', '--count', '3'],
      placeholders: ['<name>'],
      why: 'Shape it'
    });
  });

  it.each([
    ['no such', {}, 'not a command'],
    ['shape', { nope: 1 }, '"nope"'],
    ['shape', { constructor: 'x' }, '"constructor"'],
    ['shape', { count: 'five' }, '--count']
  ])('refuses %j with %j', async (command, input, text) => {
    const ctx = await contextOf();
    expect(() => ctx.nextFor(command, input, 'Shape it')).toThrow(text);
  });
});

describe('flags that choose the target of a run', () => {
  const perRun = ['--json', '--format', 'json', '--yes', '--dry-run', '--fields', 'a', '--input', '{}', '--no-input'];

  it.each([
    [['--context', 'staging', 'pair', 'one', '--cwd', 'sub', ...perRun], ['--context', 'staging', '--cwd', 'sub']],
    [['pair', 'one', '--context=staging', ...perRun], ['--context=staging']],
    [['pair', 'one', ...perRun], []]
  ])('%j gives next and nextFor steps that start with %j', async (argv, carried) => {
    expect((await exec(cli, argv)).code).toBe(0);
    const { ctx } = seen[seen.length - 1];
    expect(ctx.next(['table', 'list'], 'List them').argv).toEqual(['demo', ...carried, 'table', 'list']);
    expect(ctx.nextFor('table add', { table_name: 'users' }, 'Add it')).toMatchObject({
      command: ['demo', ...carried, 'table', 'add', 'users'].join(' '),
      argv: ['demo', ...carried, 'table', 'add', 'users']
    });
    expect(ctx.followUp([], { why: 'Again' }).argv).toEqual(['demo', ...argv]);
  });
});

describe('null for an optional property', () => {
  it.each([
    ['a top-level optional null is absent', ['--input', '{"name":"n","is_required":null}'], { name: 'n', label: 'Untitled' }],
    ['a top-level null in another spelling is absent', ['--input', '{"name":"n","isRequired":null}'], { name: 'n', label: 'Untitled' }],
    ['a null inside a list item is absent', ['--input', '{"name":"n","rules":[{"kind":"a","limit":null}]}'], { name: 'n', label: 'Untitled', rules: [{ kind: 'a' }] }],
    ['a null inside a JSON flag is absent', ['n', '--rules', '[{"kind":"a","limit":null}]'], { name: 'n', label: 'Untitled', rules: [{ kind: 'a' }] }],
    ['a property that takes null keeps it', ['--input', '{"name":"n","default_value":null,"note":null}'], { name: 'n', label: 'Untitled', default_value: null, note: null }],
    ['a null for a property with a default gets the default', ['--input', '{"name":"n","label":null}'], { name: 'n', label: 'Untitled' }]
  ])('%s', async (_case, argv, input) => {
    const result = await exec(cli, ['field', ...argv, '--json']);
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual(input);
  });

  it.each([
    ['a required property', '{"name":null}', 'at name, expected string'],
    ['a required key in a list item', '{"name":"n","rules":[{"kind":null}]}', 'at rules[0].kind, expected string']
  ])('%s still refuses null', async (_case, json, message) => {
    const result = await exec(cli, ['field', '--input', json, '--json']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.json().error.message).toContain(message);
  });

  it('reads the same way in ctx.nextFor', async () => {
    expect((await exec(cli, ['pair', 'one'])).code).toBe(0);
    const step = seen[seen.length - 1].ctx.nextFor('field', { name: 'n', is_required: null, rules: [{ kind: 'a', limit: null }], note: null }, 'Add it');
    expect(step.argv).toEqual(['demo', 'field', 'n', '--rules', '{"kind":"a"}', '--input', '{"note":null}']);
  });
});

describe('a key or a value the schema does not allow', () => {
  const schemaStep = { command: 'demo policy --schema', argv: ['demo', 'policy', '--schema'], why: 'See the input schema' };

  it.each([
    ['at the top level of --input', ['--input', '{"policies":[],"polices":[]}'], 'unknown key "polices"', 'Did you mean "policies"?'],
    ['nested in a list', ['--policies', '[{"policy_type":"AuthzEntityMembership","permisive":false}]'], 'at [0], the key "permisive" is not allowed',
      'Did you mean "permissive"? The keys allowed at [0] are policy_type, permissive, data.'],
    ['nested in an object', ['--policies', '[{"policy_type":"AuthzDirectOwner","data":{"entity_feild":"owner_id"}}]'], 'at [0].data, the key "entity_feild" is not allowed',
      'Did you mean "entity_field"? The keys allowed at [0].data are entity_field, membership_type.'],
    ['an enum value in JSON', ['--policies', '[{"policy_type":"AuthzEntityMembrship"}]'], 'at [0].policy_type, expected one of', 'Did you mean "AuthzEntityMembership"?'],
    ['a key with nothing close', ['--policies', '[{"policy_type":"AuthzDirectOwner","foo":1}]'], 'the key "foo" is not allowed', 'The keys allowed at [0] are policy_type, permissive, data.']
  ])('%s names the nearest allowed one and gives the --schema step', async (_case, flags, message, hint) => {
    const result = await exec(cli, ['policy', ...flags, '--json']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.message).toContain(message);
    expect(error.hint).toBe(hint);
    expect(meta.next).toEqual([schemaStep]);
  });

  it('names the nearest enum value of a flag', async () => {
    const result = await exec(cli, ['table', 'add', 't', '--kind', 'audt', '--json']);
    expect(result.json().error.hint).toBe('Did you mean "audit"?');
    expect(result.json().meta.next[0].argv).toEqual(['demo', 'table', 'add', '--schema']);
  });
});

describe('a command that serves a protocol', () => {
  it.each([
    ['--bogus', ['serve', '--bogus'], 'unknown-flag'],
    ['--dry-run', ['serve', '--dry-run'], 'dry-run-unsupported'],
    ['--yes', ['serve', '--yes'], 'invalid-input'],
    ['-y', ['serve', '-y'], 'invalid-input'],
    ['--context nope', ['--context', 'nope', 'serve'], 'context-unknown']
  ])('writes nothing to stdout when %s fails at start-up, in JSON and in text', async (_case, argv, code) => {
    const json = await exec(cli, [...argv, '--json']);
    expect(json.code).toBe(ExitCode.usage);
    expect(json.stdout).toBe('');
    expect(JSON.parse(json.stderr).error.code).toBe(code);
    const text = await exec(cli, argv, { tty: true });
    expect(text.code).toBe(ExitCode.usage);
    expect(text.stdout).toBe('');
    expect(text.stderr).toContain(`Error (${code})`);
  });

  it('leaves stdout to the command on success, and writes its result to stderr, in JSON and in text', async () => {
    const json = await exec(cli, ['serve', '--json']);
    expect(json.code).toBe(0);
    expect(json.stdout).toBe('PROTOCOL\n');
    expect(JSON.parse(json.stderr)).toMatchObject({ ok: true, data: { closed: true }, meta: { command: 'serve', warnings: ['closed'] } });
    const text = await exec(cli, ['serve'], { tty: true });
    expect(text.code).toBe(0);
    expect(text.stdout).toBe('PROTOCOL\n');
    expect(text.stderr).toContain('closed  true\nWarning: closed\nNext:\n  demo status  # Check\n');
  });
});

describe('the error codes of the layer', () => {
  it('give each code one sentence, none empty and none repeated', () => {
    const sentences = Object.values(COMMAND_ERROR_CODES);
    expect(Object.keys(COMMAND_ERROR_CODES)).toEqual(expect.arrayContaining([
      'unknown-command', 'unknown-flag', 'unexpected-argument', 'missing-input', 'invalid-input',
      'dry-run-unsupported', 'approval-required', 'cancelled', 'interrupted', 'failed'
    ]));
    for (const sentence of sentences) expect(sentence.trim()).toMatch(/^[A-Z].*\.$/);
    expect(new Set(sentences).size).toBe(sentences.length);
  });

  it('let a host type its own codes on a CliError', () => {
    type HostCode = 'agent-unusable' | 'unknown-agent';
    const error = new CliError<HostCode>({ code: 'agent-unusable', message: 'The agent cannot be used.' });
    const code: HostCode = error.code;
    expect(code).toBe('agent-unusable');
  });
});

describe('-y, the short form of --yes', () => {
  it('approves like --yes and takes no value, so the words after it stay arguments', async () => {
    expect((await exec(cli, ['pair', '-y', 'one', 'two', '--json'])).code).toBe(0);
    const { input, ctx } = seen[seen.length - 1];
    expect(ctx.yes).toBe(true);
    expect(input).toEqual({ a: 'one', b: 'two' });
    expect((await exec(cli, ['deploy', '-y', 'web', '--json'])).code).toBe(0);
    expect(applied).toEqual(['web']);
  });

  it('shows in help, in the manifest and in --llms', async () => {
    expect((await exec(cli, ['--help'])).stdout).toMatch(/-y, --yes +Approve the plan without a prompt/);
    expect((await exec(cli, ['--help'])).stdout).toMatch(/-h, --help +Show help/);
    expect((await exec(cli, ['--llms', '--json'])).json().globals.properties.yes['x-short']).toBe('y');
    expect((await exec(cli, ['--llms'], { raw: true })).stdout).toContain('`-y` is `--yes`');
  });

  it.each([
    ['a command', { commands: [{ name: 'x', summary: 'x', effect: 'read', input: z.object({ yes_please: z.boolean().optional().meta({ 'x-short': 'y' }) }), run: (): { data: null } => ({ data: null }) }] }],
    ['a global of the CLI', { globals: z.object({ force: z.boolean().optional().meta({ 'x-short': 'f' }) }), commands: [] }]
  ])('cannot be declared by %s', (_owner, config) => {
    expect(() => createCli({ name: 'bad', version: '0.0.0', ...config } as unknown as Parameters<typeof createCli>[0])).toThrow('short form');
  });
});

describe('a flag given twice with the same value', () => {
  it('reads as given once, since there is no value to choose between', async () => {
    expect((await exec(cli, ['table', 'add', 't', '--row-count', '2', '--row-count', '2'])).code).toBe(0);
    expect(lastInput().rowCount).toBe(2);
    expect((await exec(cli, ['table', 'add', 't', '--json', '--json'])).code).toBe(0);
  });

  it('is carried once into a step', async () => {
    const { meta } = (await exec(cli, ['--as', 'a', '--as', 'a', 'pair', 'one', '--bogus', '--json'])).json();
    expect(meta.next[0].argv.slice(0, 4)).toEqual(['demo', '--as', 'a', 'pair']);
  });
});

describe('a carried flag given more than once', () => {
  it('becomes one placeholder in the step, so the person chooses one value', async () => {
    const result = await exec(cli, ['--as', 'a', '--context', 'staging', '--as', 'b', 'pair', 'one', '--json']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.message).toContain('--as was given 2 times');
    expect(meta.next).toEqual([{
      command: 'demo --as <as> --context staging pair --schema',
      argv: ['demo', '--as', '<as>', '--context', 'staging', 'pair', '--schema'],
      placeholders: ['<as>'],
      why: 'See the input schema'
    }]);
  });
});

describe('a step that leaves out a carried flag', () => {
  const run = async (argv: string[]) => {
    expect((await exec(cli, argv)).code).toBe(0);
    return seen[seen.length - 1].ctx;
  };

  it.each([
    [['--as', 'bot', '--context', 'staging', 'pair', 'one', '--cwd', 'sub'], ['--as'], ['--context', 'staging', '--cwd', 'sub'], ['--as', 'bot', '--context', 'staging', '--cwd', 'sub']],
    [['pair', 'one', '--as=bot', '--context=staging'], ['as'], ['--context=staging'], ['--as=bot', '--context=staging']]
  ])('%j drops %j from one step, keeps the other carried flags, and keeps it in the next step', async (argv, drop, kept, all) => {
    const ctx = await run(argv);
    expect(ctx.next(['agent', 'remove', 'bot'], 'Remove it', { drop }).argv).toEqual(['demo', ...kept, 'agent', 'remove', 'bot']);
    expect(ctx.nextFor('table add', { table_name: 'users' }, 'Add it', { drop }).argv).toEqual(['demo', ...kept, 'table', 'add', 'users']);
    expect(ctx.next(['status'], 'Check').argv).toEqual(['demo', ...all, 'status']);
  });

  it.each([['--bogus'], ['--json'], ['--table-name']])('refuses to drop %s, which is not a carried global flag', async (name) => {
    const ctx = await run(['--as', 'bot', 'pair', 'one']);
    expect(() => ctx.next(['status'], 'Check', { drop: [name] })).toThrow(`cannot drop ${name}`);
    expect(() => ctx.nextFor('status', {}, 'Check', { drop: [name] })).toThrow(`cannot drop ${name}`);
  });
});

describe('the steps the layer builds itself', () => {
  it.each([
    ['missing-input', ['--context', 'staging', 'login', '--json'], ['login', '--email', '<email>', '--org', '<org>', '--json']],
    ['unknown-flag', ['--context', 'staging', 'table', 'add', 't', '--bogus', '--json'], ['table', 'add', '--help']],
    ['unexpected-argument of a command', ['table', 'add', 't', 'extra', '--context=staging', '--json'], ['table', 'add', '--help']],
    ['unexpected-argument of a group', ['--context', 'staging', 'table', '--json', '--', 'x'], ['table', '--help']],
    ['unknown-command', ['--context', 'staging', 'tabel', 'add', '--json'], ['--help']],
    ['unknown-command in a group', ['--context', 'staging', 'table', 'bogus', '--json'], ['table', '--help']],
    ['dry-run-unsupported', ['--context', 'staging', 'bump', '--dry-run', '--json'], ['bump', '--help']]
  ])('%s carries the target flags of the run', async (code, argv, words) => {
    const result = await exec(cli, ['--cwd', 'sub', ...argv]);
    const { error, meta } = result.json();
    expect(error.code).toBe(code.split(' ')[0]);
    const carried = argv.includes('--context=staging') ? ['--context=staging'] : ['--context', 'staging'];
    expect(meta.next[0].argv).toEqual(['demo', '--cwd', 'sub', ...carried, ...words]);
  });
});

describe('ctx.followUp', () => {
  it.each([
    [['pair', 'one', '--', '-x'], [['--yes']], 'demo pair one --yes -- -x'],
    [['pair', 'one', 'two', '--yes=false'], [['--yes'], { drop: ['--yes'] }], 'demo pair one two --yes'],
    [['pair', 'one', 'two', '--no-yes', '--dry-run', '--json'], [['--yes'], { drop: ['--yes', '--dry-run'] }], 'demo pair one two --json --yes'],
    [['--json', 'pair', 'one'], [['--yes'], { command: 'table add' }], 'demo --json table add one --yes'],
    [['pair', 'pair', '--json'], [[], { command: 'table add' }], 'demo table add pair --json']
  ])('%j with %j is %s', async (argv, args, command) => {
    expect((await exec(cli, argv, { raw: true })).code).toBe(0);
    const [flags, options] = args as [string[], { drop?: string[]; command?: string }?];
    const step = seen[seen.length - 1].ctx.followUp(flags, { why: 'Apply it', ...options });
    expect(step).toEqual({ command, argv: command.split(' '), why: 'Apply it' });
  });

  it('asks for the input again when a positional - comes after the separator', async () => {
    expect((await exec(cli, ['pair', 'one', '--', '-'], { raw: true })).code).toBe(0);
    expect(seen[seen.length - 1].ctx.followUp(['--yes'], { why: 'Apply it' }).why).toBe('Apply it, and pipe the same input to stdin again');
  });

  it.each([
    [{ drop: ['--bogus'] }, '--bogus'],
    [{ command: 'no such' }, 'no such']
  ])('refuses %j', async (options, text) => {
    await exec(cli, ['pair', 'one']);
    expect(() => seen[seen.length - 1].ctx.followUp(['--yes'], { why: 'Apply it', ...options })).toThrow(text);
  });
});

describe('the approval of a change', () => {
  const PLAN = planOf('web');
  const rerun = (planId: string) => ({ command: `demo deploy web --json --approve ${planId}`, argv: ['demo', 'deploy', 'web', '--json', '--approve', planId], why: 'Apply the plan', when: 'Only after a person approves this plan' });

  it('stops before the change with exit 3, the plan and its --approve step, when there is no terminal', async () => {
    const result = await exec(cli, ['deploy', 'web', '--json']);
    expect(result.code).toBe(ExitCode.approvalRequired);
    const { planId } = result.json().error.details;
    expect(result.json()).toEqual({
      ok: false,
      error: {
        code: 'approval-required',
        message: "Nothing changed. The plan needs a person's approval, and no prompt can ask: the JSON format (--json) was asked for.",
        hint: 'Show the plan to the person, then run the --approve step.',
        userActionRequired: true,
        details: { plan: PLAN, planId }
      },
      meta: { command: 'deploy', next: [rerun(planId)] }
    });
    expect(applied).toEqual([]);
  });

  it('prints the plan above the error in text format', async () => {
    const result = await exec(cli, ['deploy', 'web', '--format', 'text']);
    expect(result.code).toBe(ExitCode.approvalRequired);
    expect(result.stderr).toMatch(/^Change web\?\n {2}Change web\.\n\n {2}In \S+\n\nError \(approval-required\)/);
    expect(applied).toEqual([]);
  });

  it.each([[['--dry-run']], [['--dry-run', '--yes']], [['--dry-run', '-y']]])('returns the plan for %j, offers the real run, and changes nothing', async (flags) => {
    const result = await exec(cli, ['deploy', 'web', ...flags, '--json']);
    expect(result.code).toBe(0);
    const { planId } = result.json().data;
    expect(result.json().data).toEqual({ applied: false, plan: PLAN, planId });
    expect(result.json().meta.next).toEqual([rerun(planId)]);
    expect(applied).toEqual([]);
  });

  it('adds the flags its plan needs to the exit-3 step and the dry-run step when there is no terminal, and only then', async () => {
    const step = (command: string) => ({ command, argv: command.split(' '), why: 'Apply the plan', when: 'Only after a person approves this plan' });
    const stopped = (await exec(cli, ['deploy', 'keyed', '--json'])).json();
    const id = stopped.error.details.planId;
    expect(stopped.meta.next).toEqual([step(`demo deploy keyed --json --from-stdin --approve ${id}`)]);
    expect((await exec(cli, ['deploy', 'keyed', '--dry-run', '--json'])).json().meta.next).toEqual([step(`demo deploy keyed --json --from-stdin --approve ${id}`)]);
    const given = (await exec(cli, ['deploy', 'keyed', '--from-stdin', '--dry-run', '--json'])).json();
    expect(given.meta.next).toEqual([step(`demo deploy keyed --from-stdin --json --approve ${given.data.planId}`)]);
    expect((await exec(cli, ['deploy', 'keyed', '--dry-run'], { tty: true })).stderr).toContain(`demo deploy keyed --approve ${id}  #`);
    expect(applied).toEqual([]);
  });

  it.each([false, true])('replays approval from a file when stdin originally supplied the input (dry run: %s)', async (dryRun) => {
    const flags = dryRun ? ['--dry-run'] : [];
    const json = '{"target":"keyed"}';
    const result = (await exec(cli, ['deploy', '--input', '-', '--json', ...flags], { stdin: json })).json();
    const next = result.meta.next[0];
    expect(next.placeholders).toEqual(['<@file-with-original-json>']);
    expect(next.argv).toContain('--from-stdin');
    expect(next.argv).not.toContain('-');
    expect(next.command).not.toContain(json);
    writeFileSync(resolve(dir, 'replay.json'), json);
    const replay = next.argv.slice(1).map((word: string) => word === '<@file-with-original-json>' ? '@replay.json' : word);
    expect((await exec(cli, replay, { stdin: 'delivery' })).code).toBe(0);
    expect(applied).toEqual(['keyed']);
  });

  it.each([
    [['--yes=false', '--json'], false],
    [['--no-yes', '--json'], false],
    [['--no-input', '--format', 'json'], true]
  ])('does not take %j as approval (terminal: %s)', async (flags, tty) => {
    const result = await exec(cli, ['deploy', 'web', ...flags], { tty });
    expect(result.code).toBe(ExitCode.approvalRequired);
    expect(applied).toEqual([]);
  });

  describe('an approval of one plan, with --approve <id>', () => {
    const planIdOf = async (argv: string[]): Promise<string> => (await exec(cli, [...argv, '--json'])).json().error.details.planId;

    it('gives each plan an id, in the data of --dry-run and in the error of exit 3, and offers --approve <id> as the next step', async () => {
      const stopped = (await exec(cli, ['deploy', 'web', '--json'])).json();
      const { planId } = stopped.error.details;
      expect(planId).toMatch(/^[0-9a-f]{12}$/);
      const next = { command: `demo deploy web --json --approve ${planId}`, argv: ['demo', 'deploy', 'web', '--json', '--approve', planId], why: 'Apply the plan', when: 'Only after a person approves this plan' };
      expect(stopped.meta.next).toEqual([next]);
      const dry = (await exec(cli, ['deploy', 'web', '--dry-run', '--json'])).json();
      expect(dry.data).toEqual({ applied: false, plan: PLAN, planId });
      expect(dry.meta.next).toEqual([next]);
      expect(applied).toEqual([]);
    });

    it('applies the change while its plan is the one with that id', async () => {
      const result = await exec(cli, ['deploy', 'web', '--approve', await planIdOf(['deploy', 'web']), '--json']);
      expect(result.code).toBe(0);
      expect(applied).toEqual(['web']);
    });

    it('refuses the id once the plan has changed, shows the new plan with its id, and changes nothing', async () => {
      moving = 'before';
      const approved = await planIdOf(['deploy', 'moving']);
      moving = 'after';
      const result = await exec(cli, ['deploy', 'moving', '--approve', approved, '--json']);
      expect(result.code).toBe(ExitCode.approvalRequired);
      const { error, meta } = result.json();
      expect(error).toMatchObject({ code: 'plan-changed', details: { plan: planOf('moving after') } });
      expect(error.details.planId).not.toBe(approved);
      expect(meta.next[0].argv).toEqual(['demo', 'deploy', 'moving', '--json', '--approve', error.details.planId]);
      expect(applied).toEqual([]);
    });

    it('applies with the step that adds the flags the plan needs, since they only say how a secret arrives', async () => {
      const stopped = (await exec(cli, ['deploy', 'keyed', '--json'])).json();
      const result = await exec(cli, stopped.meta.next[0].argv.slice(1));
      expect(result.code).toBe(0);
      expect(applied).toEqual(['keyed']);
    });

    it('binds the input a plan does not show', async () => {
      const rotate: ChangeCommand<z.ZodObject<{ key_name: z.ZodString; label: z.ZodString }>> = {
        name: 'rotate',
        summary: 'Rotate the key',
        effect: 'write',
        input: z.object({ key_name: z.string().describe('The key to rotate'), label: z.string().describe('The label of the new key') }),
        plan: () => ({ plan: planOf('the key') }),
        apply: () => ({ data: {} })
      };
      const small = createCli({ name: 'demo', version: '1.0.0', commands: [rotate] });
      const idFor = async (key: string, label: string) => (await exec(small, ['rotate', '--key-name', key, '--label', label, '--json'])).json().error.details.planId;
      const first = await idFor('deploy-key', 'ci');
      expect(first).toMatch(/^[0-9a-f]{12}$/);
      expect(await idFor('deploy-key', 'ci')).toBe(first);
      expect(await idFor('other-key', 'ci')).not.toBe(first);
      expect(await idFor('deploy-key', 'deploy')).not.toBe(first);
    });

    it('binds the global flags and the directory of the run', async () => {
      const id = await planIdOf(['deploy', 'web', '--context', 'staging']);
      expect(await planIdOf(['deploy', 'web', '--context', 'production'])).not.toBe(id);
      expect(await planIdOf(['deploy', 'web', '--context', 'staging', '--cwd', 'elsewhere'])).not.toBe(id);
    });

    it.each([[['--yes']], [['--dry-run']]])('is a usage error beside %j', async (flags) => {
      const result = await exec(cli, ['deploy', 'web', '--approve', 'abcdef123456', ...flags, '--json']);
      expect(result.code).toBe(ExitCode.usage);
      expect(result.json().error.code).toBe('invalid-input');
      expect(applied).toEqual([]);
    });

    it('is a usage error for a read, which has no plan to approve', async () => {
      const result = await exec(cli, ['table', 'list', '--approve', 'abcdef123456', '--json']);
      expect(result.code).toBe(ExitCode.usage);
      expect(result.json().error).toMatchObject({ code: 'invalid-input', details: { flag: '--approve' } });
    });

    it('is a usage error for a change that has no plan', async () => {
      const result = await exec(cli, ['bump', '--approve', 'abcdef123456', '--json']);
      expect(result.code).toBe(ExitCode.usage);
      expect(result.json().error).toMatchObject({ code: 'invalid-input', details: { flag: '--approve' } });
      expect(bumped).toEqual([]);
    });
  });

  it('applies the plan with --yes', async () => {
    const result = await exec(cli, ['deploy', 'web', '--yes', '--json']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ deployed: 'web' });
    expect(applied).toEqual(['web']);
  });

  it.each([[['--dry-run']], [['--yes']], [[]]])('stops a change whose plan fails with that failure (%j), and never applies it', async (flags) => {
    const result = await exec(cli, ['deploy', 'blocked', ...flags, '--json']);
    expect(result.code).toBe(ExitCode.failure);
    expect(result.json().error).toEqual({ code: 'not-bound', message: 'There is nothing to deploy here.', hint: 'Bind the directory first.' });
    expect(applied).toEqual([]);
  });

  it('shows the plan on a terminal and applies it when the person says yes', async () => {
    const result = await exec(cli, ['destroy', 'web'], { tty: true, answers: [['(y/n)', 'y\n']] });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('Change web.');
    expect(applied).toEqual(['web']);
  });

  it('hard-blocks a destructive change without a terminal even with --yes, and allows CI break-glass', async () => {
    const blocked = await exec(cli, ['destroy', 'web', '--yes', '--json']);
    expect(blocked.code).toBe(ExitCode.signInRequired);
    expect(blocked.json().error).toMatchObject({ code: 'person-required', userActionRequired: true, details: { destructive: true, highFinding: false } });
    expect(blocked.json().meta.next[0].argv).toEqual(['demo', 'destroy', 'web']);
    expect(applied).toEqual([]);

    const allowed = await exec(cli, ['destroy', 'web', '--yes', '--json'], { env: { CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL: '1' } });
    expect(allowed.code).toBe(0);
    expect(applied).toEqual(['web']);
  });

  it('labels a change by its effect alone in --schema, the manifest and help', async () => {
    expect((await exec(cli, ['destroy', '--schema'])).json()).toMatchObject({ name: 'destroy', effect: 'destructive' });
    expect((await exec(cli, ['destroy', '--help'])).stdout).toContain('Effect: destructive');
    expect((await exec(cli, ['--help'])).stdout).toMatch(/destroy +Destroy a target +destructive\n/);
    expect((await exec(cli, ['--help'])).stdout).toMatch(/server +Run the server +own flags\n/);
  });
});

describe('a change that runs at once', () => {
  it('runs without --yes and without a terminal, and asks nothing', async () => {
    const result = await exec(cli, ['bump', '--by', '2', '--json']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ bumped: 2 });
    expect(bumped).toEqual(['2']);
    expect((await exec(cli, ['bump', '--yes', '--json'])).code).toBe(0);
    expect(bumped).toEqual(['2', '1']);
  });

  it('refuses --dry-run before it runs, because it has no plan', async () => {
    const result = await exec(cli, ['bump', '--dry-run', '--json']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.json().error).toMatchObject({ code: 'dry-run-unsupported', details: { flag: '--dry-run' } });
    expect(result.json().error.message).toContain('it changes at once');
    expect(bumped).toEqual([]);
  });

  it('says it runs at once in help', async () => {
    expect((await exec(cli, ['bump', '--help'])).stdout).toContain('Effect: write, at once');
    expect((await exec(cli, ['--help'])).stdout).toMatch(/bump +Bump a counter at once +at once\n/);
  });
});

describe('definition errors', () => {
  // These rows build definitions that the type refuses on purpose, as an untyped caller could.
  const nothing = (): { data: unknown } => ({ data: null });
  const none = async (): Promise<undefined> => undefined;
  const command = (overrides: Record<string, unknown>): CommandDefinition =>
    ({ name: 'x', summary: 'x', effect: 'read', run: nothing, ...overrides }) as unknown as CommandDefinition;
  const plan = () => ({ plan: planOf('x') });

  it.each([
    [[command({}), command({})], 'defined twice'],
    [[command({ name: 'a  b' })], 'invalid name'],
    [[command({ positionals: ['missing'], input: z.object({}) })], 'no such property'],
    [[command({ input: z.object({ json: z.boolean().optional() }) })], 'a flag the command layer owns'],
    [[command({ input: z.object({ foo_bar: z.string().optional(), fooBar: z.string().optional() }) })], 'is a spelling of both "foo_bar"'],
    [[command({ run: undefined, passthrough: none, input: z.object({}) })], 'passthrough'],
    [[command({ passthrough: none })], 'passthrough'],
    [[command({ effect: 'write' })], 'has plan() and apply() and no run()'],
    [[command({ effect: 'destructive', plan, apply: nothing })], 'has plan() and apply() and no run()'],
    [[command({ effect: 'read', run: undefined, plan, apply: nothing })], 'is a "read" command'],
    [[command({ effect: 'write', run: undefined, plan })], 'has plan() and apply()'],
    [[command({ run: undefined, serve: nothing })], "stdout: 'reserved'"],
    [[command({ stdout: 'reserved' })], 'reserves stdout'],
    [[command({ effect: 'maybe' })], 'Give it "read", "write" or "destructive"'],
    [[command({ effect: 'destructive', immediate: true })], 'runs at once (immediate: true)'],
    [[command({ effect: 'read', immediate: true })], 'runs at once (immediate: true)'],
    [[command({ effect: 'write', immediate: true, run: undefined, plan, apply: nothing })], 'runs at once (immediate: true)']
  ])('rejects %#', (commands, text) => {
    expect(() => createCli({ name: 'bad', version: '0.0.0', commands })).toThrow(text);
  });
});

describe('object keys that are also Object.prototype names', () => {
  it.each([
    [['--constructor', 'c', '--creds', '{"toString":"t","constructor":1}'], 'invalid-input'],
    [['--constructor', 'c', '--creds', '{"user":"u"}'], 'invalid-input'],
    [[], 'missing-input']
  ])('%j are unknown keys', async (flags, code) => {
    const result = await exec(cli, ['proto', ...flags, '--json']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.json().error.code).toBe(code);
  });

  it('never hands a command a __proto__ key, nor sets one on any object', async () => {
    const result = await exec(cli, ['proto', '--constructor', 'c', '--creds', '{"toString":"t","__proto__":{"polluted":1}}', '--json']);
    expect(result.code).toBe(0);
    expect(Object.keys(lastInput().creds as object)).toEqual(['toString']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('output that --schema describes', () => {
  const output = z.object({ id: z.string(), rows: z.number().int(), tags: z.array(z.string()), owner: z.object({ name: z.string() }).nullable() });
  const typed = createCli({
    name: 'typed',
    version: '1',
    commands: [{ name: 'show', summary: 'Show', effect: 'read', output, run: () => ({ data: { id: 'a1', rows: 3, tags: ['x'], owner: null } }) }]
  });

  it('prints the output schema, and the real --json data validates against it', async () => {
    const schema = (await exec(typed, ['show', '--schema'])).json().output;
    const { data } = (await exec(typed, ['show', '--json'])).json();
    expect(z.fromJSONSchema(schema).safeParse(data).success).toBe(true);
    expect(z.fromJSONSchema(schema).safeParse({ ...data, rows: 'three' }).success).toBe(false);
  });
});

describe('round trip', () => {
  const schema = z.object({
    table_name: z.string().optional(),
    rowCount: z.number().int().optional(),
    ratio: z.number().optional(),
    is_public: z.boolean().optional(),
    kind: z.enum(['plain', 'audit']).optional(),
    tags: z.array(z.string()).optional(),
    ports: z.array(z.number().int()).optional(),
    meta: z.record(z.string(), z.unknown()).optional(),
    columns: z.array(z.record(z.string(), z.unknown())).optional()
  });
  const echo = createCli({ name: 'echo', version: '0.0.0', commands: [{ name: 'echo', summary: 'Echo', effect: 'read', input: schema, run: (input) => ({ data: input }) }] });

  const inputs: Record<string, unknown>[] = [
    { table_name: 'users', rowCount: 3, ratio: 0.25, is_public: true, kind: 'audit', tags: ['a', 'b c'], ports: [80, -1], meta: { nested: { x: [1] } }, columns: [{ name: 'id' }] },
    { table_name: '', rowCount: -7, ratio: -0.5, is_public: false },
    { table_name: 'true', kind: 'plain', tags: ['--not-a-flag', '-1'] },
    { table_name: 'a=b', tags: [], ports: [0] },
    { table_name: 'ünïcødé ✓', ratio: 1e21, columns: [] }
  ];

  const words = (property: string) => property.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_');
  const spellings: Record<string, (property: string) => string> = {
    kebab: (property) => words(property).join('-'),
    snake: (property) => words(property).join('_'),
    camel: (property) => words(property).map((word, index) => (index ? word[0].toUpperCase() + word.slice(1) : word)).join('')
  };

  const argvFor = (input: Record<string, unknown>, spell: (property: string) => string): string[] =>
    Object.entries(input).flatMap(([property, value]) => {
      const flag = `--${spell(property)}`;
      const pair = (text: string) => (text.startsWith('--') ? [`${flag}=${text}`] : [flag, text]);
      if (typeof value === 'boolean') return [value ? flag : `--no-${spell(property)}`];
      if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item !== 'object')) {
        return value.flatMap((item) => pair(String(item)));
      }
      return typeof value === 'object' ? [flag, JSON.stringify(value)] : pair(String(value));
    });

  it.each(Object.keys(spellings).flatMap((spelling) => inputs.map((input, index) => [spelling, index, input] as const)))(
    '%s spelling of input %i parses back to the same object',
    async (spelling, _index, input) => {
      const result = await exec(echo, ['echo', ...argvFor(input, spellings[spelling]), '--json']);
      expect(result.code).toBe(0);
      expect(result.json().data).toEqual(input);
    }
  );
});

describe('the fixes of the second review', () => {
  const ran: string[] = [];
  const stamp: CommandDefinition = { name: 'stamp', summary: 'Stamp', effect: 'read', input: z.object({}), run: () => ({ data: { createdAt: new Date(0) } }) };
  const say: CommandDefinition = {
    name: 'say',
    summary: 'Say a word',
    effect: 'read',
    positionals: ['word'],
    input: z.object({ word: z.string().describe('The word') }),
    run: (input) => ({ data: { word: input.word } })
  };
  const slow: CommandDefinition = {
    name: 'slow',
    summary: 'Plan slowly',
    effect: 'write',
    input: z.object({}),
    plan: async () => {
      process.emit('SIGINT');
      await new Promise((settle) => setTimeout(settle, 20));
      return { plan: planOf('slowly') };
    },
    apply: () => {
      ran.push('slow');
      return { data: {} };
    }
  } as CommandDefinition;
  const spec: CommandDefinition = {
    name: 'spec',
    summary: 'Read a spec',
    effect: 'read',
    input: z.object({ spec: z.discriminatedUnion('kind', [z.object({ kind: z.literal('a'), limit: z.number().optional() }), z.object({ kind: z.literal('b') })]) }),
    run: (input) => ({ data: input })
  };
  const review = createCli({ name: 'demo', version: '1.0.0', commands: [stamp, say, slow, spec] });

  it('gives a Date in the data as its JSON text', async () => {
    expect((await exec(review, ['stamp', '--json'])).json().data).toEqual({ createdAt: '1970-01-01T00:00:00.000Z' });
  });

  it('applies no change that was interrupted while it was planned', async () => {
    const result = await exec(review, ['slow', '--yes']);
    expect(result.code).toBe(130);
    expect(ran).not.toContain('slow');
    expect(result.json().error.message).toBe('The command was interrupted (SIGINT). Nothing changed.');
  });

  it('keeps the word after a layer flag as the positional of the command', async () => {
    const result = await exec(review, ['--json', 'say', 'false']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ word: 'false' });
  });

  it('gives a delivery flag once in the approval step, in place of the false value given', async () => {
    const result = await exec(cli, ['deploy', 'keyed', '--from-stdin=false', '--dry-run', '--json']);
    const argv: string[] = result.json().meta.next[0].argv;
    expect(argv.filter((word) => word.startsWith('--from-stdin'))).toEqual(['--from-stdin']);
  });

  it('keeps the required global flags in the manifest', () => {
    const strict = createCli({ name: 'strict', version: '1.0.0', globals: z.object({ context: z.string().describe('Backend') }), commands: [say] });
    expect(strict.manifest().globals.required).toEqual(['context']);
  });

  it('reads null as not given for an optional key of a union branch', async () => {
    const result = await exec(review, ['spec', '--input', '{"spec":{"kind":"a","limit":null}}', '--json']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ spec: { kind: 'a' } });
  });
});

describe('the fixes of the third review', () => {
  const tagged: CommandDefinition = {
    name: 'tagged',
    summary: 'Read a tagged spec',
    effect: 'read',
    input: z.object({ spec: z.discriminatedUnion('kind', [z.object({ kind: z.literal('a'), limit: z.number().optional() }), z.object({ kind: z.literal('b'), limit: z.number() })]) }),
    run: (input) => ({ data: input })
  };
  const third = createCli({ name: 'demo', version: '1.0.0', commands: [tagged] });

  it('reads null as not given by the union branch the discriminator picks', async () => {
    const result = await exec(third, ['tagged', '--input', '{"spec":{"kind":"a","limit":null}}', '--json']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ spec: { kind: 'a' } });
  });
});

describe('the redesign: explicit rules where the run decides', () => {
  it('refuses a secret declared in a named schema definition', () => {
    const password = z.string().meta({ id: 'password', 'x-secret': true });
    expect(() => createCli({ name: 'demo', version: '1.0.0', commands: [{
      name: 'login', summary: 'Sign in', effect: 'read',
      input: z.object({ password }),
      run: () => ({ data: {} })
    }] })).toThrow(/marked x-secret/);
  });

  it('refuses a secret in a slot of a tuple too', () => {
    const pair: CommandDefinition = {
      name: 'pair',
      summary: 'Take a pair',
      effect: 'read',
      input: z.object({ pair: z.tuple([z.string(), z.string().meta({ 'x-secret': true })]) }),
      run: () => ({ data: {} })
    };
    expect(() => createCli({ name: 'demo', version: '1.0.0', commands: [pair] })).toThrow('"pair[1]" is marked x-secret');
  });

  it('names a server among the commands that print their own output in --llms', async () => {
    const serve = { name: 'serve', summary: 'Speak a protocol on stdout', effect: 'write', stdout: 'reserved', serve: async () => ({ data: {} }) } as CommandDefinition;
    const result = await exec(createCli({ name: 'demo', version: '1.0.0', commands: [serve] }), ['--llms'], { raw: true });
    expect(result.stdout).toMatch(/but `demo serve`[^)]*print their own output/);
  });

  it('refuses a schema that marks a secret, since a secret is never a flag or an --input value', () => {
    const login: CommandDefinition = {
      name: 'login',
      summary: 'Sign in',
      effect: 'read',
      input: z.object({ creds: z.object({ password: z.string().meta({ 'x-secret': true }) }) }),
      run: () => ({ data: {} })
    };
    expect(() => createCli({ name: 'demo', version: '1.0.0', commands: [login] })).toThrow('"creds.password" is marked x-secret');
  });

  it('reads null as not given in the items of a list that is one branch of a union', async () => {
    const listed: CommandDefinition = {
      name: 'listed',
      summary: 'Read a list or nothing',
      effect: 'read',
      input: z.object({ rules: z.union([z.array(z.object({ limit: z.number().optional() })), z.null()]) }),
      run: (input) => ({ data: input })
    };
    const result = await exec(createCli({ name: 'demo', version: '1.0.0', commands: [listed] }), ['listed', '--input', '{"rules":[{"limit":null}]}', '--json']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ rules: [{}] });
  });

  it('normalizes list items against the matching union branch', async () => {
    const listed = createCli({ name: 'demo', version: '1.0.0', commands: [{
      name: 'listed', summary: 'Read rules', effect: 'read',
      input: z.object({ rules: z.union([
        z.array(z.object({ kind: z.literal('a'), limit: z.number() })),
        z.array(z.object({ kind: z.literal('b'), limit: z.number().optional() }))
      ]) }),
      run: (input) => ({ data: input })
    }] });
    const result = await exec(listed, ['listed', '--input', '{"rules":[{"kind":"b","limit":null}]}', '--json']);
    expect(result.json().data).toEqual({ rules: [{ kind: 'b' }] });
    expect((await exec(listed, ['listed', '--input', '{"rules":[{"kind":"a","limit":null}]}', '--json'])).code).toBe(2);
  });

  it('refuses a --fields path under a parent that is kept whole when that path matches nothing', async () => {
    const result = await exec(cli, ['status', '--fields', 'owner,owner.nope', '--json']);
    expect(result.code).toBe(2);
    expect(result.json().error.details.unmatched).toEqual(['owner.nope']);
    expect((await exec(cli, ['status', '--fields', 'owner,owner.id', '--json'])).code).toBe(0);
  });

  it('reports exit 130 when a command is interrupted in its first synchronous step', async () => {
    const eager: CommandDefinition = {
      name: 'eager',
      summary: 'Stop at once',
      effect: 'read',
      passthrough: async () => {
        process.emit('SIGINT');
        return { data: { ran: true } };
      }
    };
    const result = await exec(createCli({ name: 'demo', version: '1.0.0', commands: [eager] }), ['eager']);
    expect(result.code).toBe(ExitCode.interrupted);
    expect(result.json().error.message).toBe('The command was interrupted (SIGINT). Nothing changed.');
    expect(result.exits).toEqual([ExitCode.interrupted]);
  });

  it.each([['--json'], ['--format=text']])('exits 129 on a hang-up whose terminal is gone, so the answer cannot be written (%s)', async (format) => {
    const gone = (): Writable => Object.assign(new Writable({
      write: (_chunk, _encoding, done) => done(Object.assign(new Error('write EIO'), { code: 'EIO' }))
    }), { isTTY: true });
    const hungUp: CommandDefinition = {
      name: 'hung',
      summary: 'Lose the terminal',
      effect: 'read',
      run: () => {
        process.emit('SIGHUP');
        return { data: null };
      }
    };
    const exits: number[] = [];
    const stdin = new PassThrough();
    stdin.end();
    const code = await createCli({ name: 'demo', version: '1.0.0', commands: [hungUp] })
      .run(['hung', format], { stdin, stdout: gone(), stderr: gone(), env: {}, cwd: dir, exit: (ended) => exits.push(ended) });
    await new Promise((settle) => setImmediate(settle));
    expect({ code, exits }).toEqual({ code: ExitCode.hangup, exits: [ExitCode.hangup] });
  });

  it.each([
    ['its own interrupted error', 'interrupted', {
      cause: 'The new key was revoked, and nothing was stored.',
      hint: 'Run it again to make a new key.',
      details: { revoked: 'k1' },
      next: ['demo careful']
    }],
    ['another error, such as the stopped request', 'no-backend', { next: [] }]
  ])('says in the interrupted answer what a command that settled after the abort with %s found', async (_name, code, carried) => {
    const careful: CommandDefinition = {
      name: 'careful',
      summary: 'Undo its work on an interrupt',
      effect: 'read',
      run: (_input, ctx) => new Promise((_resolve, reject) => {
        ctx.signal.addEventListener('abort', () => reject(new CliError({
          code,
          message: 'The new key was revoked, and nothing was stored.',
          hint: 'Run it again to make a new key.',
          next: [ctx.next(['careful'], 'Make a new key')],
          details: { revoked: 'k1' }
        })));
        process.emit('SIGINT');
      })
    };
    const result = await exec(createCli({ name: 'demo', version: '1.0.0', commands: [careful] }), ['careful']);
    expect(result.code).toBe(ExitCode.interrupted);
    const { error: { code: answered, message, cause, hint, details }, meta } = result.json();
    const next = (meta.next ?? []).map((step: { command: string }) => step.command).filter((command: string) => command.startsWith('demo careful'));
    expect({ answered, message, cause, hint, details, next }).toEqual({ answered: 'interrupted', message: 'The command was interrupted (SIGINT). Nothing changed.', ...carried });
  });

  it('never runs a command that was interrupted while it read its input', async () => {
    const ran: string[] = [];
    const later: CommandDefinition = {
      name: 'later',
      summary: 'Run after the input',
      effect: 'read',
      input: z.object({ name: z.string().optional() }),
      run: () => {
        ran.push('later');
        return { data: {} };
      }
    };
    const stdin = new PassThrough();
    const out = capture();
    const err = capture();
    const run = createCli({ name: 'demo', version: '1.0.0', commands: [later] }).run(['later', '--input', '-', '--json'], { stdin, stdout: out.stream, stderr: err.stream, env: {}, cwd: dir, exit: () => undefined });
    setImmediate(() => {
      process.emit('SIGINT');
      setImmediate(() => stdin.end('{}'));
    });
    expect(await run).toBe(ExitCode.interrupted);
    expect(JSON.parse(out.text()).error.message).toBe('The command was interrupted (SIGINT) while it read its input. Nothing ran.');
    await new Promise((settle) => setTimeout(settle, 20));
    expect(ran).toEqual([]);
  });
});

describe('the run modes: interaction, format and consent are resolved apart', () => {
  const STYLE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`);

  it('prints text, not JSON, when stdout is a pipe and the run gives no --json', async () => {
    const result = await exec(cli, ['status'], { tty: { stdin: true, stderr: true } });
    expect(result.stdout).toBe('All good\n');
  });

  it('prints warnings and next steps on stderr, so stdout holds only the answer', async () => {
    const result = await exec(cli, ['status'], { tty: true });
    expect(result.stdout).toBe('All good\n');
    expect(result.stderr).toBe('Warning: Low disk\nNext:\n  demo table list  # See the tables\n');
  });

  it('writes one line of JSON when stdout is not a terminal, and indented JSON on a terminal', async () => {
    const piped = await exec(cli, ['status', '--json']);
    expect(piped.stdout.trimEnd().split('\n')).toHaveLength(1);
    const shown = await exec(cli, ['status', '--json'], { tty: true });
    expect(shown.stdout).toContain('\n  "ok": true');
  });

  it.each([
    ['--json', ['--json'], {}, '--json'],
    ['--format json', ['--format', 'json'], {}, '--json'],
    ['AI_AGENT', [], { AI_AGENT: 'claude' }, 'AI_AGENT'],
    ['CLAUDECODE', [], { CLAUDECODE: '1' }, 'CLAUDECODE'],
    ['OPENCODE', [], { OPENCODE: '1' }, 'OPENCODE']
  ])('never prompts on a terminal with %s: missing input exits 2', async (_name, flags, env, reason) => {
    const result = await exec(cli, ['login', ...flags], { tty: true, env });
    expect(result.code).toBe(ExitCode.usage);
    expect(result.stdout + result.stderr).toContain('missing-input');
    expect(result.stdout + result.stderr).toContain(reason);
    expect(result.stderr).not.toContain('(--email)');
  });

  it('prompts on the terminal when only stdout is piped, as in x=$(demo table add)', async () => {
    const result = await exec(cli, ['table', 'add', '--fields', 'table_name'], { tty: { stdin: true, stderr: true }, answers: [['Name of the table', 'users\n']] });
    expect(result.code).toBe(0);
    expect(lastInput().table_name).toBe('users');
  });

  it('does not prompt when stderr is not a terminal, where the prompt would not show', async () => {
    const result = await exec(cli, ['login'], { tty: { stdin: true, stdout: true } });
    expect(result.code).toBe(ExitCode.usage);
    expect(result.stderr).toContain('stderr is not a terminal');
  });

  it('names the flag of a prompt in kebab-case, as help and errors do', async () => {
    const result = await exec(cli, ['table', 'add'], { tty: true, answers: [['Name of the table', 'users\n']] });
    expect(result.stderr).toContain('(--table-name)');
    expect(result.stderr).not.toContain('table_name');
  });

  it('styles a prompt, and leaves the style out with NO_COLOR or --no-color', async () => {
    const answers: Array<[string, string]> = [['Name of the table', 'users\n']];
    expect((await exec(cli, ['table', 'add'], { tty: true, answers: [...answers] })).stderr).toMatch(STYLE);
    expect((await exec(cli, ['table', 'add'], { tty: true, env: { NO_COLOR: '1' }, answers: [...answers] })).stderr).not.toMatch(STYLE);
    expect((await exec(cli, ['table', 'add', '--no-color'], { tty: true, answers: [...answers] })).stderr).not.toMatch(STYLE);
  });

  it('cancels with exit 130 and "Canceled." when the input ends at a prompt', async () => {
    const result = await exec(cli, ['table', 'add'], { tty: true, stdin: '' });
    expect(result.code).toBe(ExitCode.interrupted);
    expect(result.stderr).toMatch(/Canceled\. Nothing changed\.\n$/);
    expect(result.stderr).not.toContain('Error');
  });

  describe('consent by consequence and by actor', () => {
    it("applies the person's ordinary write at a terminal at once, and keeps the approval of an agent's and a script's", async () => {
      const result = await exec(cli, ['vault', 'l'], { tty: true });
      expect(result.code).toBe(0);
      expect(result.stderr).not.toContain('(y/n)');
      expect(result.stderr).toContain('stored');
      expect(result.stdout).toBe('');
      const asAgent = await exec(cli, ['vault', 'l', '--as', 'bot'], { tty: true, answers: [['(y/n)', 'y\n']] });
      expect(asAgent.code).toBe(0);
      expect(asAgent.stderr).toContain('(y/n)');
      expect((await exec(cli, ['vault', 'l', '--json'])).code).toBe(ExitCode.approvalRequired);
      expect((await exec(cli, ['vault', 'l', '--json'], { tty: true, env: { AI_AGENT: 'claude' } })).code).toBe(ExitCode.approvalRequired);
    });

    it('prints the bare id of the change on a piped stdout, for id=$(demo vault l --yes)', async () => {
      const result = await exec(cli, ['vault', 'l', '--yes'], { tty: { stdin: true, stderr: true } });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe('vault-l\n');
      expect(result.stderr).toContain('stored');
    });

    it('asks before a destructive change at a terminal, with the action as the question', async () => {
      const result = await exec(cli, ['destroy', 'web'], { tty: true, answers: [['(y/n)', 'y\n']] });
      expect(result.code).toBe(0);
      expect(result.stderr).toContain('Change web?');
      expect(result.stderr).not.toContain('Apply?');
      expect(applied).toEqual(['web']);
    });

    it('cancels with exit 130 when the person declines', async () => {
      const result = await exec(cli, ['destroy', 'web'], { tty: true, answers: [['(y/n)', 'n\n']] });
      expect(result.code).toBe(ExitCode.interrupted);
      expect(result.stderr).toMatch(/Canceled\. Nothing changed\.\n$/);
      expect(applied).toEqual([]);
    });

    it("marks the approval as a person's step, and names why no prompt could ask", async () => {
      const result = await exec(cli, ['deploy', 'web', '--json'], { tty: true, env: { CI: '1' } });
      const { error, meta } = result.json();
      expect(error.userActionRequired).toBe(true);
      expect(error.message).toContain('the CI environment variable is set');
      expect(meta.next[0].when).toBe('Only after a person approves this plan');
    });
  });
});

describe('a usage error names the flag or the argument, and never repeats the value it refuses', () => {
  const marker = 'S3cr3tW4marker';
  it.each([
    [['table', 'add', 't', `--force=${marker}`], 'invalid-input', '--force'],
    [['table', 'add', 't', '--row-count', marker], 'invalid-input', '--row-count'],
    [['table', 'add', 't', '--kind', marker], 'invalid-input', '--kind'],
    [['table', 'add', 't', marker], 'unexpected-argument', 'argument 2'],
    [['table', 'add', 't', '--force', marker], 'unexpected-argument', '--force takes a value only inline']
  ])('%j is %s, names %s, and quotes nothing it was given', async (argv, code, named) => {
    for (const format of [['--json'], []]) {
      const result = await exec(cli, [...argv, ...format], { raw: true });
      expect(result.code).toBe(ExitCode.usage);
      expect(result.stdout + result.stderr).not.toContain(marker);
      expect(result.stdout + result.stderr).toContain(code);
      expect(result.stdout + result.stderr).toContain(named);
    }
  });
});

describe('--input - beside a flag that also reads stdin', () => {
  it.each([
    [['--from-stdin'], '{"target":"piped-target"}'],
    [[], '{"target":"piped-target","from_stdin":true}']
  ])('is refused before the command reads stdin, naming both flags (%j)', async (flags, stdin) => {
    const result = await exec(cli, ['deploy', '--input', '-', ...flags], { stdin });
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.message).toContain('--input -');
    expect(error.message).toContain('--from-stdin');
    expect(error.details.flags).toEqual(['--input', '--from-stdin']);
    expect(seen.some(({ input }) => input.target === 'piped-target')).toBe(false);
  });
});

describe('the envelope of an error that no command was resolved for', () => {
  it.each([[['tabel', 'add']], [['--bogus']], [['table', '--bogus']]])('%j still carries meta.command, as null', async (argv) => {
    const { meta } = (await exec(cli, argv)).json();
    expect(meta).toHaveProperty('command', null);
  });
});

describe('a carried flag given without its value', () => {
  it('becomes a placeholder in the step, so the step does not read the next word as its value', async () => {
    const { meta } = (await exec(cli, ['status', '--context'])).json();
    expect(meta.next[0]).toEqual({
      command: 'demo --context <context> status --schema',
      argv: ['demo', '--context', '<context>', 'status', '--schema'],
      placeholders: ['<context>'],
      why: 'See the input schema'
    });
  });
});

describe('a reader that closes stdout early', () => {
  it('ends the run quietly, with the exit code of the run', async () => {
    const stdout = new Writable({
      write(_chunk, _encoding, callback) {
        callback(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      }
    });
    const stderr = capture();
    const code = await cli.run(['--llms', '--json'], { stdout, stderr: stderr.stream, env: {}, cwd: dir });
    await new Promise((settle) => setImmediate(settle));
    expect(code).toBe(0);
    expect(stderr.text()).toBe('');
  });
});

describe('a flag typed before the command words', () => {
  it('with a value it refuses, is still reported against its command, and no step repeats the value', async () => {
    const result = await exec(cli, ['--kind', 'S3cr3tW4marker', 'table', 'add', 'early']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('flag-before-command');
    expect(error.message).toContain('"demo table add"');
    expect(error.hint).toContain('--kind must be one of plain, audit.');
    expect(meta.next.map((step: { command: string }) => step.command)).toEqual(['demo table add --help']);
    expect(result.stdout).not.toContain('S3cr3tW4marker');
  });

  it('is reported against its command, with a step that moves it after the words', async () => {
    const result = await exec(cli, ['--row-count', '5', '--context', 'prod', 'table', 'add', 'early']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('flag-before-command');
    expect(error.message).toContain('"demo table add"');
    expect(error.details.flags).toEqual(['--row-count']);
    expect(meta.command).toBe('table add');
    expect(meta.next[0].argv).toEqual(['demo', '--context', 'prod', 'table', 'add', 'early', '--json', '--row-count', '5']);
    expect(seen.some(({ input }) => input.table_name === 'early')).toBe(false);
    const moved = await exec(cli, meta.next[0].argv.slice(1));
    expect(moved.code).toBe(0);
    expect(lastInput()).toMatchObject({ table_name: 'early', rowCount: 5 });
  });

  it('reads its @file from --cwd, as the moved flag will', async () => {
    mkdirSync(join(dir, 'nested'), { recursive: true });
    writeFileSync(join(dir, 'nested', 'nested-columns.json'), JSON.stringify([{ name: 'id' }]));
    const result = await exec(cli, ['--cwd', 'nested', '--columns', '@nested-columns.json', 'table', 'add', 't']);
    const { error, meta } = result.json();
    expect(error.code).toBe('flag-before-command');
    expect(error.hint).not.toContain('could not read');
    const moved = await exec(cli, meta.next[0].argv.slice(1));
    expect(moved.code).toBe(0);
    expect(lastInput()).toMatchObject({ table_name: 't', columns: [{ name: 'id' }] });
  });

  it('gets the nearest flag of its command when it is no flag of it', async () => {
    const { error, meta } = (await exec(cli, ['--tabel-name', 'x', 'table', 'add'])).json();
    expect(error.code).toBe('unknown-flag');
    expect(error.message).toContain('"demo table add"');
    expect(error.details.suggestions).toEqual(['--table-name']);
    expect(meta.command).toBe('table add');
  });

  it('never makes a word before the command words its argument', async () => {
    const marker = 'S3cr3tW4marker';
    const result = await exec(cli, ['--force', marker, 'table', 'add', 'users']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.json().error.code).toBe('unexpected-argument');
    expect(result.stdout + result.stderr).not.toContain(marker);
    expect((await exec(cli, ['oops', 'table', 'add', 'users'])).json().error.code).toBe('unknown-command');
  });

  it.each([['--dry-run', 'false'], ['--yes', 'true'], ['--json', 'true']])('reports %s %s against its command, with the inline form, and runs nothing', async (flag, value) => {
    const before = seen.length;
    const result = await exec(cli, [flag, value, 'table', 'add', 'users']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(meta.command).toBe('table add');
    expect(error).toMatchObject({ code: 'unexpected-argument', details: { flag } });
    expect(error.hint).toContain(`${flag} takes a value only inline, as ${flag}=false.`);
    expect(seen.length).toBe(before);
  });

  it('of a command that takes its own flags is moved after its words too, and the command does not run', async () => {
    const before = seen.length;
    const result = await exec(cli, ['--port', '5555', 'server', 'extra'], { raw: true });
    expect(result.code).toBe(ExitCode.usage);
    expect(result.stderr).toContain('demo server extra --port 5555');
    expect(seen.length).toBe(before);
  });

  it('of a command that serves on stdout is reported on stderr, in JSON too', async () => {
    const result = await exec(cli, ['--json', '--no-such-flag', 'serve']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error.code).toBe('unknown-flag');
  });
});

describe('did you mean', () => {
  const ran = (): { data: unknown } => ({ data: null });
  const change = (name: string, effect: 'write' | 'destructive', extra: Partial<ChangeCommand> = {}): CommandDefinition => ({
    name,
    summary: name,
    effect,
    plan: () => ({ plan: planOf(name) }),
    apply: ran,
    ...extra
  } as CommandDefinition);
  const words = createCli({
    name: 'demo',
    version: '1.0.0',
    globals: z.object({ context: z.string().optional() }),
    flagSuggestFor: { context: ['profile'] },
    commands: [
      { name: 'access explain', summary: 'Explain', effect: 'read', suggestFor: ['access show', 'access list'], run: ran },
      change('access set', 'destructive'),
      { name: 'item get', summary: 'Get', effect: 'read', run: ran },
      change('item set', 'destructive'),
      { name: 'whoami', summary: 'Who', effect: 'read', suggestFor: ['auth', 'me'], run: ran },
      { name: 'login', summary: 'Sign in', effect: 'write', immediate: true, suggestFor: ['auth', 'auth login'], run: ran },
      { name: 'logout', summary: 'Sign out', effect: 'write', immediate: true, suggestFor: ['auth'], run: ran },
      { name: 'mcp', summary: 'Serve', effect: 'read', stdout: 'reserved', serve: async () => ({ data: null }) },
      change('vault', 'write', {
        input: z.object({ key_stdin: z.boolean().optional().meta({ 'x-delivery': true }) }),
        flagSuggestFor: { key_stdin: ['key', 'password'] }
      } as Partial<ChangeCommand>)
    ]
  });

  it.each([
    [['access', 'show'], ['access explain']],
    [['access', 'sho'], ['access explain']],
    [['auth'], ['whoami', 'login', 'logout']],
    [['auth', 'login'], ['login', 'whoami', 'logout']],
    [['me'], ['whoami']],
    [['mc'], ['mcp']],
    [['item', 'bet'], ['item get', 'item set']]
  ])('%j suggests %j: the names it means, the nearest only, a read before a change', async (argv, suggestions) => {
    const { error } = (await exec(words, argv)).json();
    expect(error.code).toBe('unknown-command');
    expect(error.details.suggestions).toEqual(suggestions);
  });

  it.each([
    [['vault', '--password', 'x'], ['--key-stdin']],
    [['vault', '--force'], ['--yes']],
    [['vault', '-f'], ['--yes']],
    [['vault', '--plan'], ['--dry-run']],
    [['vault', '--profile', 'x'], ['--context']]
  ])('%j suggests %j for a flag name that means it', async (argv, suggestions) => {
    const { error } = (await exec(words, argv)).json();
    expect(error.code).toBe('unknown-flag');
    expect(error.details.suggestions).toEqual(suggestions);
  });

  it('never runs a command or reads a flag by a name it only suggests', async () => {
    expect((await exec(words, ['access', 'show'])).code).toBe(ExitCode.usage);
    expect((await exec(words, ['vault', '--password'])).code).toBe(ExitCode.usage);
    expect(JSON.stringify(words.manifest())).not.toContain('access show');
  });

  it.each([
    [{ suggestFor: ['access set'] }, 'a command'],
    [{ flagSuggestFor: { key_stdin: ['dry-run'] } }, 'already a flag'],
    [{ flagSuggestFor: { nope: ['x'] } }, 'no such property']
  ])('refuses the definition %j', (extra, text) => {
    expect(() => createCli({
      name: 'bad',
      version: '0.0.0',
      commands: [change('access set', 'destructive'), change('vault', 'write', { input: z.object({ key_stdin: z.boolean().optional() }), ...extra } as Partial<ChangeCommand>)]
    })).toThrow(text);
  });
});

describe('a list flag whose items are JSON', () => {
  const NodeItem = z.union([
    z.string().regex(/^[A-Z][A-Za-z0-9]*$/, { error: 'a node type is a name such as DataOwner' }),
    z.looseObject({ $type: z.string(), data: z.record(z.string(), z.unknown()).optional() })
  ]);
  const items = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [{
      name: 'build',
      summary: 'Build',
      effect: 'read',
      input: z.object({
        rule: z.array(z.looseObject({ $type: z.string(), privileges: z.array(z.string()).optional() })).optional().describe('A rule'),
        node: z.array(NodeItem).optional()
      }),
      run: record
    }]
  });
  const rule = { $type: 'Owner', privileges: ['select'] };

  it.each([
    [['--rule', JSON.stringify(rule)], { rule: [rule] }],
    [['--rule', JSON.stringify(rule), '--rule', '{"$type":"All"}'], { rule: [rule, { $type: 'All' }] }],
    [['--rule', JSON.stringify([rule, { $type: 'All' }])], { rule: [rule, { $type: 'All' }] }],
    [['--node', 'DataOwner', '--node', '{"$type":"DataX","data":{"a":1}}'], { node: ['DataOwner', { $type: 'DataX', data: { a: 1 } }] }],
    [['--node', '["DataOwner",{"$type":"DataX"}]'], { node: ['DataOwner', { $type: 'DataX' }] }]
  ])('%j takes one JSON item per flag, or one JSON array of them', async (flags, expected) => {
    const result = await exec(items, ['build', ...flags]);
    expect(result.code).toBe(0);
    expect(lastInput()).toEqual(expected);
  });

  it.each([
    [['--rule', '{"$type": S3cr3tW4marker}'], '--rule is not valid: at [0], it is not JSON.'],
    [['--rule', '{"$type":"All"}', '--rule', '{"$type":"S3cr3tW4marker"'], '--rule is not valid: at [1], it is not JSON (the error is at character 25)'],
    [['--rule', '{"privileges":["S3cr3tW4marker"]}'], '--rule is not valid: at [0], the required key "$type" is missing'],
    [['--node', 'data-S3cr3tW4marker'], '--node is not valid: at [0], a node type is a name such as DataOwner'],
    [['--node', 'DataOwner', '--node', '{"data":{"S3cr3tW4marker":1}}'], '--node is not valid: at [1], the required key "$type" is missing']
  ])('%j names the flag and the item, and quotes none of it', async (flags, message) => {
    const result = await exec(items, ['build', ...flags]);
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.details.flag).toBe(flags[flags.length - 2]);
    expect(error.message).toContain(message);
    expect(result.stdout).not.toContain('S3cr3tW4marker');
  });

  it('shows the item schema in --schema and the JSON form in help', async () => {
    const schema = (await exec(items, ['build', '--schema'])).json();
    expect(schema.input.properties.rule.items.required).toEqual(['$type']);
    expect(schema.input.properties.node.items.anyOf).toHaveLength(2);
    const help = (await exec(items, ['build', '--help'])).stdout;
    expect(help).toMatch(/--rule <json\|@file>\.\.\. +A rule \(repeatable\)/);
    expect(help).toContain('--node <text|json|@file>...');
  });

  it('writes each item as one JSON word in a step, which reads back to the same list', async () => {
    expect((await exec(items, ['build'])).code).toBe(0);
    const ctx = seen[seen.length - 1].ctx;
    const input = { rule: [rule, { $type: 'All' }], node: ['DataOwner', { $type: 'DataX' }] };
    const step = ctx.nextFor('build', input, 'Build it');
    expect(step.argv).toEqual(['demo', 'build', '--rule', JSON.stringify(rule), '--rule', '{"$type":"All"}', '--node', 'DataOwner', '--node', '{"$type":"DataX"}']);
    expect((await exec(items, [...step.argv.slice(1), '--json'])).code).toBe(0);
    expect(lastInput()).toEqual(input);
  });
});

describe('the root help', () => {
  it('lists each group on one line with the words of its commands, before the global flags', async () => {
    const root = (await exec(cli, ['--help'])).stdout;
    expect(root).toMatch(/\n {2}table +add, list\n/);
    expect(root).not.toMatch(/\n {2}table add +Add a table/);
    expect(root).toMatch(/\n {2}deploy +Deploy a target +write\n/);
    expect(root).toMatch(/\n {2}destroy +Destroy a target +destructive\n/);
    expect(root.indexOf('Commands:')).toBeLessThan(root.indexOf('Global flags:'));
    expect(root).toContain('Run "demo <group> --help" for the commands of a group');
  });

  it('says what a write does on the terminal of the person: it applies at once, and a destructive change asks', async () => {
    for (const page of [(await exec(cli, ['--help'])).stdout, (await exec(cli, ['table', '--help'])).stdout]) {
      expect(page).not.toContain('"write" and "destructive" commands show a plan and ask first');
      expect(page).not.toContain('every change stops with exit 3');
      expect(page).not.toContain('--yes applies any plan');
      expect(page).toContain('a "write" applies at once');
      expect(page).toContain('a non-destructive "write" stops with exit 3');
      expect(page).toContain('exit 4 (person-required)');
    }
    const llms = (await exec(cli, ['--llms'], { raw: true })).stdout;
    expect(llms).not.toContain('--yes` applies any plan');
    expect(llms).toContain('a non-destructive write stops with exit 3');
    expect(llms).toContain('exit 4 (`person-required`)');
    const reference = renderReference(cli.manifest());
    expect(reference).toContain('a non-destructive write stops with exit 3');
    expect(reference).toContain('exit 4 (person-required)');
  });

  it('shows a bare command alongside its subcommands instead of hiding the bare command', async () => {
    const dual = createCli({
      name: 'demo',
      version: '1.0.0',
      commands: [
        { name: 'env', summary: 'Show the active environment', effect: 'read', run: () => ({ data: {} }) },
        { name: 'env set', summary: 'Set the active environment', effect: 'write', immediate: true, run: () => ({ data: {} }) },
        {
          name: 'release',
          summary: 'Publish a release',
          effect: 'write',
          plan: () => ({ plan: planOf('release') }),
          apply: () => ({ data: {} })
        },
        { name: 'release status', summary: 'Show release status', effect: 'read', run: () => ({ data: {} }) },
        { name: 'release rollback', summary: 'Roll back a release', effect: 'destructive', plan: () => ({ plan: planOf('rollback') }), apply: () => ({ data: {} }) }
      ]
    });
    const root = (await exec(dual, ['--help'])).stdout;
    expect(root).toMatch(/\n {2}env +Show the active environment \(subcommands: set\)\n/);
    expect(root).toMatch(/\n {2}release +Publish a release \(subcommands: status, rollback\) +write\n/);
  });

  it('routes extra words after a 0-positional command that is also a group prefix to unknown-command so subcommand synonyms work', async () => {
    const envCli = createCli({
      name: 'demo',
      version: '1.0.0',
      commands: [
        {
          name: 'env',
          summary: 'Show the active environment',
          effect: 'read',
          suggestFor: ['env list', 'env show', 'env status'],
          run: () => ({ data: { active: 'local' } })
        },
        {
          name: 'env set',
          summary: 'Set the active environment',
          effect: 'write',
          immediate: true,
          positionals: ['target'],
          input: z.object({ target: z.string() }),
          suggestFor: ['env use', 'env switch'],
          run: ({ target }) => ({ data: { target } })
        },
        {
          name: 'cfg',
          summary: 'Show config',
          effect: 'read',
          input: z.object({ mode: z.string().optional() }),
          run: (input) => ({ data: input })
        },
        {
          name: 'cfg set',
          summary: 'Set config',
          effect: 'write',
          immediate: true,
          run: () => ({ data: {} })
        }
      ]
    });

    // Bare command still runs normally.
    expect((await exec(envCli, ['env'])).json()).toMatchObject({ ok: true, data: { active: 'local' }, meta: { command: 'env' } });
    // Real subcommand still runs normally.
    expect((await exec(envCli, ['env', 'set', 'localnet'])).json()).toMatchObject({ ok: true, data: { target: 'localnet' }, meta: { command: 'env set' } });
    // Unknown subcommand synonyms fall through to unknown-command instead of unexpected-argument on `env`.
    const useRes = await exec(envCli, ['env', 'use', 'localnet']);
    expect(useRes.code).toBe(ExitCode.usage);
    expect(useRes.json().error).toMatchObject({ code: 'unknown-command', details: { suggestions: ['env set', 'env'] } });
    expect(useRes.json().error.hint).toContain('"env set"');

    const listRes = await exec(envCli, ['env', 'list']);
    expect(listRes.code).toBe(ExitCode.usage);
    expect(listRes.json().error).toMatchObject({ code: 'unknown-command', details: { suggestions: ['env'] } });

    // A 0-positional group-prefix command with its own input flags still accepts its flags and values.
    const cfgRes = await exec(envCli, ['cfg', '--mode', 'fast']);
    expect(cfgRes.code).toBe(0);
    expect(cfgRes.json().data).toEqual({ mode: 'fast' });

    // A bare boolean switch followed by an inline-only value still resolves to the command for its hint.
    const switchRes = await exec(envCli, ['env', '--yes', 'false']);
    expect(switchRes.code).toBe(ExitCode.usage);
    expect(switchRes.json().error.code).toBe('unexpected-argument');
    expect(switchRes.json().error.hint).toContain('--yes takes a value only inline');
  });
});

/** The words a POSIX shell reads from a command line, which may go on over lines that end in a backslash. */
const shellWords = (line: string): string[] => execFileSync('/bin/sh', ['-c', `printf '%s\\0' ${line}`]).toString('utf8').split('\0').slice(0, -1);

describe('a boolean flag', () => {
  it('takes a value only inline, so the word after it is an argument', async () => {
    expect((await exec(cli, ['table', 'add', '--force', 'false'])).code).toBe(0);
    expect(lastInput()).toMatchObject({ table_name: 'false', force: true });
    const extra = (await exec(cli, ['table', 'add', 't', '--force', 'true'])).json().error;
    expect(extra.code).toBe('unexpected-argument');
    expect(extra.hint).toContain('--force takes a value only inline, as --force=false, so the word after it is read as an argument.');
  });
});

/** A union of plain types as zod 4.6 and later write it: one `type` array, where zod 4.4 writes anyOf branches. */
function asTypeArray<T extends z.ZodUnion>(union: T): T {
  union._zod.toJSONSchema = () => ({ type: union.options.map((option) => option._zod.def.type) });
  return union;
}

describe.each([
  ['anyOf branches', <T extends z.ZodUnion>(union: T): T => union],
  ['a type array', asTypeArray]
])('a flag of several scalar types, as %s', (_form, form) => {
  const defaults = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [{
      name: 'field add',
      summary: 'Add a field',
      effect: 'read',
      input: z.object({ default_value: form(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional().describe('The default') }),
      run: (input, ctx) => {
        seen.push({ input, ctx });
        return { data: input, next: [ctx.nextFor('field add', input, 'Again')] };
      }
    }]
  });

  it.each([
    ['0', 0], ['-1.5', -1.5], ['true', true], ['hello', 'hello'], ['"0"', '0'], ['[1]', '[1]'], ['', ''], ['null', null]
  ])('reads %j as JSON of one of its types, or else as text', async (word, value) => {
    expect((await exec(defaults, ['field', 'add', `--default-value=${word}`])).json().data).toEqual({ default_value: value });
  });

  it.each([[0], [true], [null], ['hello'], ['0'], ['true'], ['-1'], [' 0'], ['"x"']])('writes %j in a step that reads back the same', async (value) => {
    const { meta } = (await exec(defaults, ['field', 'add', '--input', JSON.stringify({ default_value: value })])).json();
    expect((await exec(defaults, meta.next[0].argv.slice(1))).json().data).toEqual({ default_value: value });
  });

  it('says in help how to give text that reads as JSON', async () => {
    const help = (await exec(defaults, ['field', 'add', '--help'], { raw: true })).stdout;
    expect(help).toContain('--default-value <text|number|boolean>');
    expect(help).toContain('The default (JSON of a number, a boolean or null is that value, other words are text; give the text 0 as \'"0"\')');
  });
});

describe('--version', () => {
  it('prints one JSON envelope with --json, and the bare version in text', async () => {
    expect((await exec(cli, ['--version', '--json'])).json()).toEqual({ ok: true, data: { version: '1.2.3' }, meta: { command: null } });
    expect((await exec(cli, ['--version'], { raw: true })).stdout).toBe('1.2.3\n');
  });
});

describe('a control character in text output', () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const hostile = `${ESC}]0;retitled${BEL}${ESC}[2Jboom\r`;
  const shown = '\\x1b]0;retitled\\x07\\x1b[2Jboom\\x0d';
  const loud = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [
      { name: 'say', summary: 'Say', effect: 'read', run: () => ({ data: { said: hostile }, text: `said: ${hostile}\tdone`, warnings: [hostile] }) },
      { name: 'fail', summary: 'Fail', effect: 'read', run: () => { throw new CliError({ code: 'failed', message: `server said ${hostile}` }); } },
      {
        name: 'change',
        summary: 'Change',
        effect: 'write',
        plan: () => ({ plan: { title: `Change ${hostile}?`, message: `Change ${hostile}.`, target: { kind: 'workspace', cwd: dir } } }),
        apply: () => ({ data: {} })
      } as CommandDefinition
    ]
  });

  it.each([[['say']], [['fail']], [['change', '--dry-run']]])('%j is shown escaped, and the JSON envelope keeps the value', async (argv) => {
    const text = await exec(loud, argv, { raw: true });
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    expect(text.stdout + text.stderr).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    expect(text.stdout + text.stderr).toContain(shown);
    expect((await exec(loud, [...argv, '--json'])).stdout).toContain(JSON.stringify(hostile).slice(1, -1));
  });
});

describe('a list on stdout', () => {
  const shelves = (data: Array<Record<string, unknown>>, text?: (ctx: CommandContext) => string) => createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [{
      name: 'shelf list',
      summary: 'List shelves',
      effect: 'read',
      run: (_input, ctx) => ({ data, ...(text ? { text: text(ctx) } : {}) })
    }]
  });
  const rows = [{ name: 'oak', size: 3 }, { name: 'pine tree', size: 12 }];
  const ownTable = (ctx: CommandContext) => ctx.table(['', 'NAME', 'SIZE'], [['*', 'oak', '3'], ['', 'pine\ttree', '12']]);

  it('writes an empty list as nothing on stdout in a pipe, and its sentence on stderr', async () => {
    const piped = await exec(shelves([], () => 'No shelves yet.'), ['shelf', 'list'], { raw: true });
    expect(piped).toMatchObject({ code: 0, stdout: '', stderr: 'No shelves yet.\n' });
    expect((await exec(shelves([]), ['shelf', 'list'], { raw: true })).stdout).toBe('');
    expect((await exec(shelves([], () => 'No shelves yet.'), ['shelf', 'list'], { tty: true })).stdout).toBe('No shelves yet.\n');
  });

  it('writes a table in a pipe as its header line, the data keys as they are, then one tab-separated line per row, with no padding', async () => {
    expect((await exec(shelves(rows), ['shelf', 'list'], { raw: true })).stdout).toBe('name\tsize\noak\t3\npine tree\t12\n');
    expect((await exec(shelves(rows, ownTable), ['shelf', 'list'], { raw: true })).stdout).toBe('\tNAME\tSIZE\n*\toak\t3\n\tpine tree\t12\n');
  });

  it('prints a boolean cell as true or false and a null cell blank, on a terminal and in a pipe', async () => {
    const flags: Array<Record<string, unknown>> = [{ name: 'oak', open: true, painted: false, note: null }];
    expect((await exec(shelves(flags), ['shelf', 'list'], { raw: true })).stdout).toBe('name\topen\tpainted\tnote\noak\ttrue\tfalse\t\n');
    expect((await exec(shelves(flags), ['shelf', 'list'], { tty: true })).stdout).toBe('NAME  OPEN  PAINTED  NOTE\noak   true  false\n');
  });

  it('aligns a table under its header on a terminal', async () => {
    expect((await exec(shelves(rows), ['shelf', 'list'], { tty: true })).stdout).toBe('NAME       SIZE\noak        3\npine tree  12\n');
    expect((await exec(shelves(rows, ownTable), ['shelf', 'list'], { tty: true })).stdout).toBe('   NAME       SIZE\n*  oak        3\n   pine tree  12\n');
  });
});

describe('help on a terminal', () => {
  const example = `demo go --with-a-very-long-flag-name 'a quoted value that must stay whole' --and-another-flag`;
  const json = '{ "$type": "AuthzDirectOwner", "privileges": ["select", "insert", "update", "delete"] }';
  const diagram = 'person --> agent key --> backend --> database --> table rows --> the answer';
  const long = createCli({
    name: 'demo',
    version: '1.0.0',
    description: 'A CLI whose help has long lines. '.repeat(6),
    topics: [{
      name: 'guide',
      summary: 'A guide',
      body: `${'Prose that runs on and on. '.repeat(8)}\n\n\`\`\`\n${example}\n\`\`\`\n\n\`\`\`\nA_LONG_VARIABLE_NAME_TAKING_THE_ROW  what it does, said in a good many words\nSHORT                                what it does\n\`\`\`` +
        `\n\n\`\`\`\n${json}\n${diagram}\n\`\`\``
    }],
    commands: [{
      name: 'go',
      summary: 'Go somewhere',
      effect: 'read',
      description: 'It goes. '.repeat(20),
      input: z.object({ with_a_very_long_flag_name: z.string().optional().describe('What it takes, said in many words. '.repeat(4)) }),
      examples: [{ command: example, description: 'One example' }],
      run: record
    }]
  });

  it.each([[['--help']], [['go', '--help']], [['help', 'guide']]])('%j fits the width of the terminal, and an example still pastes as one command', async (argv) => {
    const fitted = (await exec(long, argv, { tty: true, columns: 50 })).stdout;
    expect(fitted.trimEnd().split('\n').filter((line) => line.length > 50)).toEqual([]);
    if (argv[0] !== '--help') {
      const pasted = /demo go --(?:.* \\\n)*.*/.exec(fitted)[0];
      expect(shellWords(pasted)).toEqual(shellWords(example));
    }
    const piped = (await exec(long, argv, { raw: true })).stdout;
    expect(piped.split('\n').some((line) => line.length > 50)).toBe(true);
  });

  it('breaks only a code line that starts with the CLI name as a command; JSON and a diagram wrap as text', async () => {
    const lines = (await exec(long, ['help', 'guide'], { tty: true, columns: 50 })).stdout.split('\n');
    const from = lines.findIndex((line) => line.includes('"$type"'));
    expect(from).toBeGreaterThan(0);
    expect(lines.slice(from).filter((line) => line.endsWith(' \\'))).toEqual([]);
    expect(lines.slice(0, from).some((line) => line.endsWith(' \\'))).toBe(true);
  });

  it.each([[20, 40], [300, 100]])('on a terminal %i columns wide, fits the help to %i columns', async (columns, width) => {
    const prose = (await exec(long, ['go', '--help'], { tty: true, columns })).stdout.split('\n').filter((line) => line.includes('It goes.'));
    expect(prose.filter((line) => line.length > width)).toEqual([]);
    expect(prose.some((line) => line.length > width - 10)).toBe(true);
  });
});

describe('the effect column of a command list on a terminal', () => {
  const change = (name: string, summary: string, effect: 'write' | 'destructive'): CommandDefinition =>
    ({ name, summary, effect, plan: () => ({ plan: planOf(name) }), apply: () => ({ data: null }) }) as CommandDefinition;
  const listed = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [
      { name: 'whoami', summary: 'Show who is signed in', effect: 'read', run: () => ({ data: null }) },
      change('relation add', 'Link two tables', 'write'),
      change('setup agent', 'Set up this project for an agent host, with its config files and its instructions', 'destructive'),
      change('db delete', 'Delete a database and every table, row and file it holds', 'destructive'),
      change('db create', 'Create a database', 'write')
    ]
  });
  const effectAt = (lines: string[], effect: string) =>
    lines.filter((line) => line.endsWith(`  ${effect}`)).map((line) => line.length - effect.length);

  it.each([[['--help'], 80], [['--help'], 60], [['db', '--help'], 60], [['db', '--help'], 50]])('keeps %j at %i columns in its own column, apart from the summary', async (argv, columns) => {
    const lines = (await exec(listed, argv, { tty: true, columns })).stdout.split('\n');
    expect(lines.filter((line) => line.length > columns)).toEqual([]);
    expect(lines.filter((line) => /\S (write|destructive)$/.test(line))).toEqual([]);
    expect(new Set([...effectAt(lines, 'write'), ...effectAt(lines, 'destructive')]).size).toBe(1);
  });

  it('puts the effect after the summary in parentheses where no column fits beside it', async () => {
    const lines = (await exec(listed, ['--help'], { tty: true, columns: 40 })).stdout.split('\n');
    expect(lines.filter((line) => line.length > 40)).toEqual([]);
    expect(lines.filter((line) => /\S (write|destructive)$/.test(line))).toEqual([]);
    expect(lines.join(' ')).toContain('(destructive)');
  });
});

describe('a layer flag one edit from, or at the start of, an input flag', () => {
  const grants: string[] = [];
  const near = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [
      {
        name: 'grant',
        summary: 'Grant',
        effect: 'write',
        immediate: true,
        positionals: ['name'],
        input: z.object({ name: z.string(), schema_changes: z.boolean().optional() }),
        run: ({ name }: { name: string }) => {
          grants.push(name);
          return { data: { granted: name } };
        }
      },
      {
        name: 'add',
        summary: 'Add',
        effect: 'write',
        input: z.object({ field: z.array(z.string()).optional() }),
        plan: () => ({ plan: planOf('add') }),
        apply: (input: { field?: string[] }) => ({ data: { fields: input.field ?? [] } })
      }
    ]
  });

  it('--schema beside input runs nothing and points to the input flag it is near', async () => {
    const result = await exec(near, ['grant', 'helper', '--schema']);
    expect(result.code).toBe(ExitCode.usage);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.details.flag).toBe('--schema');
    expect(error.hint).toContain('--schema-changes');
    expect(grants).toEqual([]);
    expect((await exec(near, ['grant', '--schema'])).code).toBe(0);
  });

  it('--fields that is not a list of data paths stops before the plan, and its step moves the value to the flag it is near', async () => {
    const result = await exec(near, ['add', '--fields', 'title:text,done:boolean', '--yes']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error).toMatchObject({ code: 'invalid-input', message: '--fields is not valid: item 1 is not a data path.', details: { flag: '--fields', suggestions: ['--field'] } });
    expect(error.hint).toContain('Did you mean --field, a flag of "demo add"?');
    expect(meta.next[0].argv).toEqual(['demo', 'add', '--yes', '--json', '--field=title:text', '--field=done:boolean']);
    expect((await exec(near, meta.next[0].argv.slice(1))).json().data).toEqual({ fields: ['title:text', 'done:boolean'] });
    expect((await exec(near, ['add', '--fields', 'title:text', '--dry-run'])).code).toBe(ExitCode.usage);
  });
});

describe('--fields of a command that declares its output', () => {
  const ran: string[] = [];
  const shaped = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [{
      name: 'shelf list',
      summary: 'List shelves',
      effect: 'read',
      output: z.array(z.object({ name: z.string(), owner: z.object({ id: z.string() }), meta: z.record(z.string(), z.unknown()) })),
      run: () => {
        ran.push('shelf list');
        return { data: [{ name: 'oak', owner: { id: 'u1' }, meta: { color: 'red' } }] };
      }
    }, {
      name: 'shelf add',
      summary: 'Add a shelf',
      effect: 'write',
      output: z.object({ name: z.string() }),
      plan: () => ({ plan: planOf('shelf add') }),
      apply: () => ({ data: { name: 'oak' } })
    } as CommandDefinition]
  });

  it('checks the paths of a dry run against the plan it prints, not the output of the change', async () => {
    const result = await exec(shaped, ['shelf', 'add', '--dry-run', '--fields', 'planId']);
    expect(result.code).toBe(0);
    expect(Object.keys(result.json().data)).toEqual(['planId']);
  });

  it('refuses a path the output does not have, before the command runs', async () => {
    const result = await exec(shaped, ['shelf', 'list', '--fields', 'name,owner.nope']);
    expect(result.code).toBe(ExitCode.usage);
    expect(result.json().error).toMatchObject({ message: '--fields is not valid: item 2 is not a path in the output of "demo shelf list".', details: { flag: '--fields' } });
    expect(ran).toEqual([]);
    const through = await exec(shaped, ['shelf', 'list', '--fields', 'name,owner.id,meta.color']);
    expect(through.json().data).toEqual([{ name: 'oak', owner: { id: 'u1' }, meta: { color: 'red' } }]);
  });
});

describe('missing input whose flag has an example', () => {
  const shelf = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [{
      name: 'shelf add',
      summary: 'Add a shelf',
      effect: 'read',
      positionals: ['name'],
      input: z.object({
        name: z.string(),
        tag: z.array(z.string().regex(/^[a-z]+$/, { error: 'a tag is lower-case letters' })).optional(),
        rule: z.array(z.looseObject({ $type: z.string() })).min(1).meta({ examples: [[{ $type: 'Owner' }]] }),
        size: z.number().optional()
      }),
      run: record
    }]
  });

  it('offers the given input with the example as a first step, which replays', async () => {
    const result = await exec(shelf, ['--json', 'shelf', 'add', '--name=-x', '--tag', 'a', '--size', '3']);
    expect(result.code).toBe(ExitCode.usage);
    const { error, meta } = result.json();
    expect(error.code).toBe('missing-input');
    expect(meta.next.map((step: { why: string }) => step.why)).toEqual(['Run it with the example of --rule', 'See every input property']);
    const replay = await exec(shelf, meta.next[0].argv.slice(1));
    expect(replay.code).toBe(0);
    expect(lastInput()).toEqual({ name: '-x', tag: ['a'], size: 3, rule: [{ $type: 'Owner' }] });
  });

  it('keeps the example of a flag whose schema transforms, when the schema takes it as input', async () => {
    const trimmed = createCli({
      name: 'demo',
      version: '1.0.0',
      commands: [{
        name: 'tag',
        summary: 'Tag',
        effect: 'read',
        input: z.object({
          rule: z.array(z.object({ $type: z.string().transform((value) => value.trim()) })).min(1).meta({ examples: [[{ $type: 'Owner' }]] }),
          count: z.string().transform(Number).optional().meta({ examples: [5] })
        }),
        run: record
      }]
    });
    const { input } = (await exec(trimmed, ['tag', '--schema'])).json();
    expect(input.properties.rule.examples).toEqual([[{ $type: 'Owner' }]]);
    expect(input.properties.count.examples).toBeUndefined();
    const { meta } = (await exec(trimmed, ['--json', 'tag'])).json();
    expect(meta.next[0].why).toBe('Run it with the example of --rule');
  });

  it('reports a given value that is not valid first, since a step with it would fail too', async () => {
    const { error } = (await exec(shelf, ['--json', 'shelf', 'add', 'x', '--tag', 'B4D'])).json();
    expect(error.code).toBe('invalid-input');
    expect(error.message).toContain('--tag is not valid: at [0], a tag is lower-case letters');
  });

  it('names a missing argument as the usage line does, and leaves it as a placeholder in the step', async () => {
    const { error, meta } = (await exec(shelf, ['--json', 'shelf', 'add', '--tag', 'a'])).json();
    expect(error.message).toBe('"demo shelf add" needs <name> and --rule.');
    expect(error.hint).toBe('Pass <name> and --rule, or the whole input with --input.');
    expect(error.details.missing).toEqual(['<name>', '--rule']);
    expect(meta.next[0]).toMatchObject({
      argv: ['demo', 'shelf', 'add', '<name>', '--tag', 'a', '--rule', '{"$type":"Owner"}', '--json'],
      placeholders: ['<name>'],
      why: 'Fill in <name>, then run it with the example of --rule'
    });
    expect(meta.next[1].why).toBe('See every input property');
  });

  it('puts the reason a missing input is needed before the hint, when its schema gives one', async () => {
    const needy = createCli({
      name: 'demo',
      version: '1.0.0',
      commands: [{
        name: 'tag',
        summary: 'Tag',
        effect: 'read',
        input: z.object({ rule: z.array(z.string()).min(1).meta({ examples: [['a']], 'x-needed': 'Without a rule, nothing is tagged.' }) }),
        run: record
      }]
    });
    const { error } = (await exec(needy, ['--json', 'tag'])).json();
    expect(error.hint).toBe('Without a rule, nothing is tagged. Pass --rule, or the whole input with --input.');
  });

  it('reports a given value that is not valid before the placeholders of the missing ones', async () => {
    const { error } = (await exec(shelf, ['--json', 'shelf', 'add', '--tag', 'B4D'])).json();
    expect(error.code).toBe('invalid-input');
    expect(error.details.flag).toBe('--tag');
  });

  it('fills a missing flag that takes one value with that value, so the step replays', async () => {
    const grant = createCli({
      name: 'demo',
      version: '1.0.0',
      commands: [{
        name: 'grant',
        summary: 'Grant',
        effect: 'read',
        positionals: ['name'],
        input: z.object({ name: z.string(), schema_changes: z.literal(true), level: z.literal('admin') }),
        run: record
      }]
    });
    const { meta } = (await exec(grant, ['--json', 'grant', 'helper'])).json();
    expect(meta.next[0]).toEqual({
      command: 'demo grant helper --schema-changes --level admin --json',
      argv: ['demo', 'grant', 'helper', '--schema-changes', '--level', 'admin', '--json'],
      why: 'Run it with --schema-changes and --level'
    });
    expect((await exec(grant, meta.next[0].argv.slice(1))).code).toBe(0);
    expect(lastInput()).toEqual({ name: 'helper', schema_changes: true, level: 'admin' });
  });
});

describe('an input rule across properties', () => {
  const update = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: [{
      name: 'field update',
      summary: 'Update a field',
      effect: 'read',
      input: z.object({ field: z.string(), name: z.string().optional(), type: z.string().optional() }).superRefine((input, issues) => {
        if (input.name === undefined && input.type === undefined) issues.addIssue({ code: 'custom', message: 'give --name or --type, or both' });
      }),
      run: record
    }]
  });

  it('names the whole input, with no flag, when the values came from flags', async () => {
    const { error } = (await exec(update, ['--json', 'field', 'update', '--field', 'title'])).json();
    expect(error.code).toBe('invalid-input');
    expect(error.message).toBe('"demo field update" is not valid: give --name or --type, or both.');
    expect(error.details).toEqual({ issues: [{ message: 'give --name or --type, or both' }] });
  });

  it('names --input as the flag when --input was given', async () => {
    const { error } = (await exec(update, ['--json', 'field', 'update', '--input', '{"field":"title"}'])).json();
    expect(error.message).toBe('"demo field update" is not valid: give --name or --type, or both.');
    expect(error.details).toEqual({ flag: '--input', issues: [{ flag: '--input', message: 'give --name or --type, or both' }] });
  });
});

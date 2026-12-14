import { type ConfirmPrompt, defineHarnessTool, type GatePolicy, identifierParam, type PlanTarget, requireApproval, type ToolFailure } from '@agentic-kit/harness';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PassThrough, Writable } from 'stream';
import { z } from 'zod';

import { type CommandDefinition, createCli, toCliCommands, toolCallStep, toolCommand, toolFailureExit } from '../src';

const cwd = mkdtempSync(join(tmpdir(), 'agentic-command-'));
const calls: Array<{ tool: string; params: unknown; cwd: string }> = [];

const listTool = defineHarnessTool({
  name: 'list_things',
  label: 'List things',
  description: 'List the things.',
  parameters: z.object({ prefix: z.string().optional() }),
  effect: 'read',
  async execute(params, ctx) {
    calls.push({ tool: 'list_things', params, cwd: ctx.cwd });
    const things = params.prefix === 'z' ? [] : ['a', 'b'];
    const message = things.length ? `${things.length} things.` : 'No things yet.';
    return { content: [{ type: 'text', text: message }], details: { things, message } };
  }
});

// Its details are an object for MCP hosts; the command's data is the rows alone.
const rowsTool = defineHarnessTool({
  name: 'list_rows',
  label: 'List rows',
  description: 'List the rows of a table.',
  parameters: z.object({ prefix: z.string().optional() }),
  effect: 'read',
  async execute(params) {
    const rows = params.prefix === 'z' ? [] : [{ id: '1', body: 'a' }, { id: '2', body: 'b' }];
    return { content: [{ type: 'text', text: `${rows.length} rows.` }], details: { table: 'things', rows, total: 3 } };
  }
});

// Gated as a db tool is: it runs only while its plan is the one the run approved.
const deleteTool = requireApproval(defineHarnessTool({
  name: 'delete_thing',
  label: 'Delete thing',
  description: 'Delete a thing.',
  parameters: z.object({ thing_name: identifierParam() }),
  effect: 'destructive',
  async execute(params, ctx) {
    calls.push({ tool: 'delete_thing', params, cwd: ctx.cwd });
    return { content: [{ type: 'text', text: `Deleted ${params.thing_name}` }], details: { deleted: params.thing_name } };
  }
}));

const createTool = defineHarnessTool({
  name: 'create_thing',
  label: 'Create thing',
  description: 'Create a thing.',
  parameters: z.object({
    thing_name: identifierParam(),
    size: z.number().int().min(1).optional(),
    note: z.union([z.string(), z.null()]).optional(),
    replace: z.boolean().optional()
  }),
  effect: 'write',
  async execute(params, ctx) {
    calls.push({ tool: 'create_thing', params, cwd: ctx.cwd });
    return { content: [{ type: 'text', text: `Created ${params.thing_name}` }], details: { created: params.thing_name } };
  }
});

let failure: ToolFailure;
const connectTool = defineHarnessTool({
  name: 'connect_thing',
  label: 'Connect thing',
  description: 'Connect a thing.',
  parameters: z.object({}),
  effect: 'read',
  async execute() {
    return { content: [{ type: 'text', text: failure.message }], details: { connected: false, message: failure.message }, failure };
  }
});

const TARGET = { kind: 'account', apiEndpoint: 'http://api.localhost:3000/graphql', account: { userId: 'user-1' } } as const;
const TABLE_TARGET: PlanTarget = {
  kind: 'database',
  database: { id: 'db-1', name: 'app' },
  apiEndpoint: 'http://api.localhost:3000/graphql',
  account: { userId: 'user-1' },
  table: { id: 'table-1', schemaId: 'schema-1' }
};
let target: PlanTarget = TARGET;

// A read that suggests what to do after it.
const suggestTool = defineHarnessTool({
  name: 'suggest_thing',
  label: 'Suggest thing',
  description: 'Suggest a thing.',
  parameters: z.object({}),
  effect: 'read',
  async execute() {
    return {
      content: [{ type: 'text', text: 'Suggested.' }],
      details: { suggested: true },
      calls: [
        { tool: 'delete_thing', input: { thing_name: 'old' }, why: 'Delete the old thing' },
        { tool: 'create_thing', input: { size: 2 }, why: 'Make a new one', choose: ['thing_name'] }
      ]
    };
  }
});

const unrendered: Array<{ tool: string; reason: string }> = [];

let ready = true;
const notReady: ToolFailure = {
  code: 'not-bound',
  message: 'No .env found in the project.',
  hint: 'Create a thing first, then retry.'
};
const prompted: string[] = [];
const gate: GatePolicy = {
  isGated: () => true,
  resolvePrompt: async (event) => {
    prompted.push(event.toolName);
    if (!ready) return { kind: 'blocked', failure: notReady };
    const name = String(event.input?.thing_name);
    return {
      kind: 'ask',
      prompt: {
        title: 'Change thing?',
        message: `Change the thing "${name}".`,
        target,
        preview: { kind: 'policies', tableName: name, policies: ['AuthzDirectOwner'] }
      },
      input: event.input
    };
  }
};

const quickInput = z.object({ spec: z.string().describe('name:size') });

const cli = createCli({
  name: 'demo',
  version: '1.0.0',
  commands: toCliCommands([
    toolCommand(listTool, { name: 'thing list', empty: (details) => details.things.length === 0 }),
    toolCommand(rowsTool, {
      name: 'thing rows',
      data: (details) => details.rows,
      warnings: (details) => (details.total > details.rows.length ? [`Showing ${details.rows.length} of ${details.total} rows.`] : [])
    }),
    toolCommand(deleteTool, { name: 'thing delete', positionals: ['thing_name'] }),
    toolCommand(createTool, {
      name: 'thing quick',
      input: quickInput,
      positionals: ['spec'],
      mapInput: ({ spec }: { spec: string }) => {
        const [thing_name, size] = spec.split(':');
        return { thing_name, size: Number(size) };
      }
    }),
    toolCommand(createTool, {
      name: 'thing create',
      positionals: ['thing_name'],
      id: (details) => details.created,
      next: (details, params, ctx) => [ctx.next(['thing', 'delete', params.thing_name], `Undo ${details.created}`)]
    }),
    toolCommand(connectTool, { name: 'thing connect' }),
    toolCommand(suggestTool, { name: 'thing suggest' })
  ], {
    gate,
    onUnrenderedCall: (call, reason) => unrendered.push({ tool: call.tool, reason }),
    // What the CLI passes: the command a person runs for a failure code, built for this run, and where it goes.
    failureNext: (failure, ctx, calls, _command) => {
      if (failure.code === 'signed-out') return [...calls, ctx.next(['login'], 'Sign in')];
      if (failure.code === 'not-bound') return [...calls, ctx.next(['db', 'create', 'my app'], 'Create a database for this directory')];
      if (failure.code === 'name-taken') return [ctx.next(['thing', 'use', 'posts'], 'Use the thing you hold'), ...calls];
      return calls;
    }
  })
});

function capture(onWrite?: (text: string) => void) {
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

/**
 * `answers`: when stderr contains the first string, type the second into stdin. `tty`: stdin, stdout and stderr are
 * terminals. A run with no terminal is a program's: unless it picks a format, it asks for JSON, as a program does.
 */
async function run(given: string[], options: { tty?: boolean; answers?: Array<[string, string]>; env?: NodeJS.ProcessEnv } = {}) {
  const argv = options.tty || given.some((word) => word === '--json' || word === '--format') ? given : [...given, '--json'];
  const stdin = new PassThrough();
  const stdout = capture();
  const answers = [...(options.answers ?? [])];
  const stderr = capture((text) => {
    if (answers.length && text.includes(answers[0][0])) {
      const [, keys] = answers.shift();
      setImmediate(() => stdin.write(keys));
    }
  });
  if (options.tty) {
    Object.assign(stdin, { isTTY: true });
    Object.assign(stdout.stream, { isTTY: true });
    Object.assign(stderr.stream, { isTTY: true });
  }
  const code = await cli.run(argv, { stdin, stdout: stdout.stream, stderr: stderr.stream, env: options.env ?? {}, cwd, exit: () => undefined });
  return { code, stdout: stdout.text(), stderr: stderr.text(), json: () => JSON.parse(stdout.text()) };
}

const plan: ConfirmPrompt = {
  title: 'Change thing?',
  message: 'Change the thing "posts".',
  target: TARGET,
  preview: { kind: 'policies', tableName: 'posts', policies: ['AuthzDirectOwner'] }
};

beforeEach(() => {
  calls.length = 0;
  prompted.length = 0;
  ready = true;
  target = TARGET;
});

describe('a read', () => {
  it('runs without asking the gate, and returns the details as data', async () => {
    const result = await run(['thing', 'list', '--prefix', 'a', '--dry-run']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ things: ['a', 'b'], message: '2 things.' });
    expect(calls).toEqual([{ tool: 'list_things', params: { prefix: 'a' }, cwd }]);
    expect(prompted).toEqual([]);
  });

  it('prints the text content of the tool in text format', async () => {
    const result = await run(['thing', 'list', '--format', 'text']);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('2 things.\n');
  });

  it('writes nothing on stdout in a pipe when the read found nothing, and its text on stderr', async () => {
    const result = await run(['thing', 'list', '--prefix', 'z', '--format', 'text']);
    expect(result).toMatchObject({ code: 0, stdout: '', stderr: 'No things yet.\n' });
    expect((await run(['thing', 'list', '--prefix', 'z'])).json().data).toEqual({ things: [], message: 'No things yet.' });
  });
});

describe('a change', () => {
  it('stops a safe write with approval-required, the plan and its --approve step when it is not interactive and has no approval', async () => {
    const result = await run(['thing', 'create', 'posts']);
    expect(result.code).toBe(3);
    const { error, meta } = result.json();
    expect(error.code).toBe('approval-required');
    expect(error.details).toEqual({ plan, planId: expect.stringMatching(/^[0-9a-f]{12}$/) });
    expect(error.hint).toMatch(/plan/);
    const id = error.details.planId;
    expect(meta.next).toEqual([{ command: `demo thing create posts --json --approve ${id}`, argv: ['demo', 'thing', 'create', 'posts', '--json', '--approve', id], why: expect.any(String), when: 'Only after a person approves this plan' }]);
    expect(calls).toEqual([]);
  });

  it('hard-blocks a destructive change with person-required (exit 4) even with --yes when not interactive', async () => {
    const result = await run(['thing', 'delete', 'posts', '--yes']);
    expect(result.code).toBe(4);
    const { error, meta } = result.json();
    expect(error.code).toBe('person-required');
    expect(error.userActionRequired).toBe(true);
    expect(error.details).toMatchObject({ plan, destructive: true, highFinding: false });
    expect(meta.next[0].argv).toEqual(['demo', 'thing', 'delete', 'posts']);
    expect(calls).toEqual([]);
  });

  it('prints the plan above the approval-required error in text format', async () => {
    const result = await run(['thing', 'create', 'posts', '--format', 'text']);
    expect(result.code).toBe(3);
    expect(result.stderr).toMatch(/^Change thing\?\n {2}Change the thing "posts"\.\n\n {2}At \S+, as user user-1\n\nError \(approval-required\)/);
    expect(calls).toEqual([]);
  });

  it('returns the plan for --dry-run, offers the real run, and changes nothing', async () => {
    const result = await run(['thing', 'create', 'posts', '--dry-run', '--yes']);
    expect(result.code).toBe(0);
    const id = result.json().data.planId;
    expect(result.json().data).toEqual({ applied: false, plan, planId: id });
    expect(result.json().meta.next).toEqual([{ command: `demo thing create posts --json --approve ${id}`, argv: ['demo', 'thing', 'create', 'posts', '--json', '--approve', id], why: expect.any(String), when: 'Only after a person approves this plan' }]);
    expect(calls).toEqual([]);
  });

  it.each([[['--dry-run']], [['--yes']], [[]]])('stops a blocked call with the gate\'s failure (%j), and never runs it', async (flags) => {
    ready = false;
    const result = await run(['thing', 'delete', 'posts', ...flags]);
    expect(result.code).toBe(1);
    expect(result.json().error).toEqual({
      code: 'not-bound',
      message: 'No .env found in the project.',
      hint: 'Create a thing first, then retry.'
    });
    expect(calls).toEqual([]);
  });

  it('runs with --yes', async () => {
    const result = await run(['thing', 'create', 'posts', '--yes']);
    expect(result.code).toBe(0);
    expect(result.json().data).toEqual({ created: 'posts' });
    expect(calls).toEqual([{ tool: 'create_thing', params: { thing_name: 'posts' }, cwd }]);
  });

  it.each([
    ['--yes with CI break-glass', ['thing', 'delete', 'posts', '--yes'], { env: { CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL: '1' } }],
    ['a yes on a terminal', ['thing', 'delete', 'posts'], { tty: true, answers: [['(y/n)', 'y\n']] as Array<[string, string]> }]
  ])('applies the approved plan through the tool\'s own check (%s), and refuses when the plan changes before apply', async (_how, argv, options) => {
    target = TABLE_TARGET;
    expect((await run(argv, options)).code).toBe(0);
    expect(calls).toEqual([{ tool: 'delete_thing', params: { thing_name: 'posts' }, cwd }]);
    calls.length = 0;
    // The table is replaced while the person reads the plan: the tool makes the plan again at apply and refuses.
    const replaced: PlanTarget = { ...TABLE_TARGET, table: { id: 'table-2', schemaId: 'schema-1' } } as PlanTarget;
    let planned = 0;
    const realResolve = gate.resolvePrompt;
    gate.resolvePrompt = async (event, gateCwd) => {
      planned += 1;
      if (planned > 1) target = replaced;
      return realResolve(event, gateCwd);
    };
    try {
      const result = await run(argv, options);
      expect(result.code).toBe(1);
      expect(result.stdout + result.stderr).toContain('plan-changed');
      expect(calls).toEqual([]);
    } finally {
      gate.resolvePrompt = realResolve;
    }
  });

  it('prints the ID of what it made alone on stdout, and its receipt on stderr, so a script can read it', async () => {
    const result = await run(['thing', 'create', 'posts', '--yes', '--format', 'text']);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('posts\n');
    expect(result.stderr).toContain('Created posts');
  });

  it('binds the input a plan does not show', async () => {
    const idOf = async (size: string) => (await run(['thing', 'create', 'widgets', '--size', size, '--dry-run'])).json().data.planId;
    expect(await idOf('1')).not.toBe(await idOf('2'));
  });

  it('asks the gate for a write, and returns options.next', async () => {
    const write = await run(['thing', 'create', 'widgets', '--yes']);
    expect(write.json().meta.next).toEqual([{ command: 'demo thing delete widgets', argv: ['demo', 'thing', 'delete', 'widgets'], why: 'Undo widgets' }]);
    expect(prompted).toEqual(['create_thing']);
  });
});

describe('the interactive confirm', () => {
  it('shows the plan and runs when the person approves', async () => {
    const result = await run(['thing', 'delete', 'posts'], { tty: true, answers: [['(y/n)', 'y\n']] });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('Change the thing "posts".');
    expect(calls).toHaveLength(1);
  });

  it('cancels with exit 130 when the person declines', async () => {
    const result = await run(['thing', 'delete', 'posts'], { tty: true, answers: [['(y/n)', 'n\n']] });
    expect(result.code).toBe(130);
    expect(result.stderr).toContain('Canceled. Nothing changed.');
    expect(calls).toEqual([]);
  });
});

describe('input', () => {
  it('fails with invalid-input and names each bad flag when the tool schema, its input, rejects the params', async () => {
    const result = await run(['thing', 'create', 'bad\u0001name', '--size', '0', '--yes']);
    expect(result.code).toBe(2);
    const { error } = result.json();
    expect(error.code).toBe('invalid-input');
    expect(error.details.issues.map((issue: { flag: string }) => issue.flag)).toEqual(['<thing-name>', '--size']);
    expect(error.message).toContain('<thing-name>');
    expect(calls).toEqual([]);
    expect(prompted).toEqual([]);
  });

  it('builds the params with mapInput from a friendlier input', async () => {
    const result = await run(['thing', 'quick', 'widgets:3', '--yes']);
    expect(result.code).toBe(0);
    expect(calls).toEqual([{ tool: 'create_thing', params: { thing_name: 'widgets', size: 3 }, cwd }]);
  });

  it('validates what mapInput returns with the tool schema', async () => {
    const result = await run(['thing', 'quick', 'widgets:none', '--yes']);
    expect(result.code).toBe(2);
    expect(result.json().error.details.issues.map((issue: { path: string }) => issue.path)).toEqual(['size']);
    expect(calls).toEqual([]);
  });

  it('takes a nullable property as a flag and as null in --input', async () => {
    await run(['thing', 'create', 'a', '--note', 'hi', '--yes']);
    await run(['thing', 'create', '--input', '{"thing_name":"b","note":null}', '--yes']);
    expect(calls.map((call) => call.params)).toEqual([{ thing_name: 'a', note: 'hi' }, { thing_name: 'b', note: null }]);
  });
});

describe('a call a tool suggests', () => {
  it('becomes the first next step of a success, with a placeholder for an input left to choose', async () => {
    const { meta } = (await run(['thing', 'suggest'])).json();
    expect(meta.next).toEqual([
      { command: 'demo thing delete old', argv: ['demo', 'thing', 'delete', 'old'], why: 'Delete the old thing' },
      expect.objectContaining({ argv: expect.arrayContaining(['demo', 'thing', 'create', '--size', '2']), placeholders: [expect.any(String)], why: 'Make a new one' })
    ]);
  });

  it('is written with the flags of the command bound to its tool, through the binding', async () => {
    const renameTool = defineHarnessTool({
      name: 'rename_thing',
      label: 'Rename thing',
      description: 'Rename a thing.',
      parameters: z.object({ old_name: z.string(), new_name: z.string() }),
      effect: 'read',
      async execute() {
        return { content: [{ type: 'text', text: 'Renamed.' }], details: {}, calls: [{ tool: 'rename_thing', input: { old_name: 'a', new_name: 'b' }, why: 'Again' }] };
      }
    });
    const renaming = createCli({
      name: 'demo',
      version: '1.0.0',
      commands: toCliCommands([
        toolCommand(renameTool, {
          name: 'thing rename',
          input: z.object({ from: z.string(), to: z.string() }),
          positionals: ['from', 'to'],
          mapInput: ({ from, to }: { from: string; to: string }) => ({ old_name: from, new_name: to }),
          toInput: (params) => ({ from: params.old_name, to: params.new_name })
        })
      ], { gate })
    });
    const stdout = capture();
    await renaming.run(['thing', 'rename', 'x', 'y', '--json'], { stdin: new PassThrough(), stdout: stdout.stream, stderr: capture().stream, env: {}, cwd });
    expect(JSON.parse(stdout.text()).meta.next).toEqual([{ command: 'demo thing rename a b', argv: ['demo', 'thing', 'rename', 'a', 'b'], why: 'Again' }]);
  });
});

describe('the inputs a binding requires', () => {
  it('come from the input schema, so building the CLI runs no transform of a tool parameter', () => {
    let made = 0;
    const tagTool = defineHarnessTool({
      name: 'tag_thing',
      label: 'Tag thing',
      description: 'Tag a thing.',
      parameters: z.object({ name: z.string(), tag: z.string().optional().transform((tag) => tag ?? `tag-${++made}`) }),
      effect: 'read',
      async execute() {
        return { content: [{ type: 'text', text: 'Tagged.' }], details: {} };
      }
    });
    createCli({ name: 'demo', version: '1.0.0', commands: toCliCommands([toolCommand(tagTool, { name: 'thing tag' })], { gate }) });
    expect(made).toBe(0);
  });
});

describe('a tool bound to two commands', () => {
  const changeTool = defineHarnessTool({
    name: 'change_thing',
    label: 'Change thing',
    description: 'Rename or resize a thing.',
    parameters: z.object({ thing_name: z.string(), new_name: z.string().optional(), new_size: z.number().optional() }),
    effect: 'read',
    async execute() {
      const calls = [{ tool: 'change_thing', input: { thing_name: 'a', new_size: 2 }, why: 'Resize it' }];
      return { content: [], details: {}, failure: { code: 'conflict', message: 'It does not fit.', calls } };
    }
  });
  const cli = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: toCliCommands([
      toolCommand(changeTool, {
        name: 'thing change',
        input: z.object({ thing_name: z.string(), new_name: z.string().optional() }),
        positionals: ['thing_name'],
        mapInput: (input: { thing_name: string; new_name?: string }) => input
      }),
      toolCommand(changeTool, {
        name: 'thing grow',
        input: z.object({ thing_name: z.string(), by: z.number() }),
        positionals: ['thing_name'],
        mapInput: ({ thing_name, by }: { thing_name: string; by: number }) => ({ thing_name, new_size: by }),
        toInput: () => {
          throw new Error('grow takes no absolute size');
        }
      }),
      toolCommand(changeTool, {
        name: 'thing set',
        input: z.object({ thing_name: z.string(), size: z.number(), mode: z.enum(['soft', 'hard']) }),
        positionals: ['thing_name'],
        mapInput: ({ thing_name, size }: { thing_name: string; size: number }) => ({ thing_name, new_size: size }),
        toInput: (params) => (params.new_size === undefined ? undefined : { thing_name: params.thing_name, size: params.new_size })
      }),
      toolCommand(changeTool, {
        name: 'thing resize',
        input: z.object({ thing_name: z.string(), size: z.number() }),
        positionals: ['thing_name'],
        mapInput: ({ thing_name, size }: { thing_name: string; size: number }) => ({ thing_name, new_size: size }),
        toInput: (params) => (params.new_size === undefined ? undefined : { thing_name: params.thing_name, size: params.new_size })
      })
    ], { gate })
  });

  it('writes a call as a step of the one command that takes its input', async () => {
    const stdout = capture();
    await cli.run(['thing', 'change', 'x', '--json'], { stdin: new PassThrough(), stdout: stdout.stream, stderr: capture().stream, env: {}, cwd });
    expect(JSON.parse(stdout.text()).meta.next[0].argv).toEqual(['demo', 'thing', 'resize', 'a', '--size', '2']);
  });
});

describe('a tool read whose data is not its details', () => {
  it('renders the rows as the table, picks fields of each row, and gives the warnings', async () => {
    const json = (await run(['thing', 'rows'])).json();
    expect(json.data).toEqual([{ id: '1', body: 'a' }, { id: '2', body: 'b' }]);
    expect(json.meta.warnings).toEqual(['Showing 2 of 3 rows.']);
    expect((await run(['thing', 'rows', '--fields', 'id'])).json().data).toEqual([{ id: '1' }, { id: '2' }]);
    const text = await run(['thing', 'rows', '--format', 'text']);
    expect(text.stdout).toBe('id\tbody\n1\ta\n2\tb\n');
    expect(text.stderr).toContain('Warning: Showing 2 of 3 rows.');
  });

  it('is an empty read when it has no rows', async () => {
    const text = await run(['thing', 'rows', '--prefix', 'z', '--format', 'text']);
    expect(text.code).toBe(0);
    expect(text.stdout).toBe('');
  });
});

describe('a tool failure', () => {
  it.each([
    ['signed-out', 4],
    ['app-signed-out', 4],
    ['step-up-required', 4],
    ['no-backend', 4],
    ['invalid-input', 2],
    ['not-found', 1]
  ] as const)('%s exits %i with the tool details', async (code, exitCode) => {
    expect(toolFailureExit(code)).toBe(exitCode);
    failure = { code, message: 'It failed.', hint: 'Retry.', retryable: true };
    const result = await run(['thing', 'connect']);
    expect(result.code).toBe(exitCode);
    expect(result.json().error).toEqual({
      code,
      message: 'It failed.',
      hint: 'Retry.',
      retryable: true,
      ...(exitCode === 4 ? { userActionRequired: true } : {}),
      details: { connected: false, message: 'It failed.' }
    });
  });

  it('puts the error id and the backend context next to the tool details', async () => {
    failure = {
      code: 'query-too-large',
      message: 'The query asks for more rows than this backend allows.',
      errorId: '0123456789abcdef',
      context: { cost: 1010100, limit: 1000000 }
    };
    const { error } = (await run(['thing', 'connect'])).json();
    expect(error.details).toEqual({
      connected: false,
      message: 'The query asks for more rows than this backend allows.',
      errorId: '0123456789abcdef',
      context: { cost: 1010100, limit: 1000000 }
    });
  });

  it('gives the next steps the CLI names for a failed call', async () => {
    failure = { code: 'signed-out', message: 'No session.' };
    const result = await run(['thing', 'connect']);
    expect(result.json().meta.next).toEqual([{ command: 'demo login', argv: ['demo', 'login'], why: 'Sign in' }]);
  });

  it('gives the next steps the CLI names for a blocked call', async () => {
    ready = false;
    const result = await run(['thing', 'delete', 'posts']);
    expect(result.json().meta.next).toEqual([{ command: "demo db create 'my app'", argv: ['demo', 'db', 'create', 'my app'], why: 'Create a database for this directory' }]);
  });

  it('puts the calls a failure suggests first in the next steps, as commands, before the CLI\'s own', async () => {
    failure = {
      code: 'signed-out',
      message: 'Refused.',
      calls: [{ tool: 'create_thing', input: { thing_name: 'posts', replace: true }, why: 'Make it again' }]
    };
    const { meta } = (await run(['thing', 'connect'])).json();
    expect(meta.next).toEqual([
      { command: 'demo thing create posts --replace', argv: ['demo', 'thing', 'create', 'posts', '--replace'], why: 'Make it again' },
      { command: 'demo login', argv: ['demo', 'login'], why: 'Sign in' }
    ]);
  });

  it('puts the CLI\'s own step first when its failureNext leads with it', async () => {
    failure = {
      code: 'name-taken',
      message: 'Taken.',
      calls: [{ tool: 'create_thing', input: { size: 2 }, why: 'Take another name', choose: ['thing_name'] }]
    };
    const { meta } = (await run(['thing', 'connect'])).json();
    expect(meta.next.map((step: { why: string }) => step.why)).toEqual(['Use the thing you hold', 'Take another name']);
  });

  it('gives no step, and does not fail the command, for a call no command can render', async () => {
    unrendered.length = 0;
    failure = {
      code: 'failed',
      message: 'Refused.',
      calls: [
        { tool: 'unbound_tool', input: {}, why: 'Nothing renders it' },
        { tool: 'create_thing', input: { thing_name: 'posts', colour: 'red' }, why: 'A key the command lacks' }
      ]
    };
    const result = await run(['thing', 'connect']);
    expect(result.json().error.code).toBe('failed');
    expect(result.json().meta.next ?? []).toEqual([]);
    expect(unrendered.map((entry) => entry.tool)).toEqual(['unbound_tool', 'create_thing']);
  });
});

describe('a tool that fails after the run was interrupted', () => {
  const stopping = (effect: 'read' | 'write') => defineHarnessTool({
    name: `stop_${effect}`,
    label: 'Stop',
    description: 'Fail once the run is interrupted.',
    parameters: z.object({}),
    effect,
    async execute() {
      process.emit('SIGINT');
      return {
        content: [{ type: 'text', text: 'Stopped.' }],
        details: { stopped: true },
        failure: {
          code: 'backend-unreachable',
          message: 'The backend did not answer the request for the thing "posts" (the request was stopped), so it may have been made all the same.',
          hint: 'Run it again with the same name.',
          calls: [{ tool: 'create_thing', input: { thing_name: 'posts' }, why: 'Finish the thing' }]
        }
      };
    }
  });
  const stopped = createCli({
    name: 'demo',
    version: '1.0.0',
    commands: toCliCommands([
      toolCommand(stopping('write'), { name: 'thing make' }),
      toolCommand(stopping('read'), { name: 'thing look' }),
      toolCommand(createTool, { name: 'thing create', positionals: ['thing_name'] })
    ], { gate })
  });
  const runStopped = async (argv: string[]) => {
    const stdout = capture();
    const code = await stopped.run([...argv, '--json'], { stdin: new PassThrough(), stdout: stdout.stream, stderr: capture().stream, env: {}, cwd, exit: () => undefined });
    return { code, answer: JSON.parse(stdout.text()) };
  };

  it('in a change says what the change left, with its hint and step; in a read it is the echo of the stop and adds nothing', async () => {
    const change = await runStopped(['thing', 'make', '--yes']);
    expect(change.code).toBe(130);
    expect(change.answer.error).toMatchObject({
      code: 'interrupted',
      message: 'The command was interrupted (SIGINT).',
      cause: 'The backend did not answer the request for the thing "posts" (the request was stopped), so it may have been made all the same.',
      hint: 'Run it again with the same name.'
    });
    expect(change.answer.meta.next.map((step: { command: string }) => step.command)).toContain('demo thing create posts');

    const read = await runStopped(['thing', 'look']);
    expect(read.code).toBe(130);
    expect(read.answer.error).toEqual({ code: 'interrupted', message: 'The command was interrupted (SIGINT). Nothing changed.' });
    expect(JSON.stringify(read.answer.meta)).not.toContain('thing create');
  });
});

describe('toolCallStep', () => {
  const entries = [
    toolCommand(deleteTool, { name: 'thing delete', positionals: ['thing_name'] }),
    toolCommand(createTool, {
      name: 'thing quick',
      input: quickInput,
      positionals: ['spec'],
      mapInput: ({ spec }: { spec: string }) => {
        const [thing_name, size] = spec.split(':');
        return { thing_name, size: Number(size) };
      }
    }),
    toolCommand(createTool, { name: 'thing create', positionals: ['thing_name'] }),
    toolCommand(connectTool, { name: 'thing connect' })
  ];
  const call = { tool: 'create_thing', input: { thing_name: 'posts', replace: true }, why: 'Make it again' };
  const step = toolCallStep(entries, { onUnrenderedCall: () => { throw new Error('Observer failed'); } });
  // A command that renders the call with the renderer, inside a run, as a host such as the CLI's mcp command does.
  const probe: CommandDefinition = {
    name: 'probe',
    summary: 'Render a call',
    effect: 'read',
    run: (_input, ctx) => ({
      data: { plain: step(call, ctx), dropped: step(call, ctx, { drop: ['--as'] }), unbound: step({ tool: 'unbound_tool', input: {}, why: 'None' }, ctx) ?? null }
    })
  };
  const carrying = createCli({
    name: 'demo',
    version: '1.0.0',
    globals: z.object({ as: z.string().optional().meta({ description: 'Run as this agent', 'x-carry': true }) }),
    commands: [...toCliCommands(entries, { gate }), probe]
  });
  const runCarrying = async (argv: string[]) => {
    const stdout = capture();
    await carrying.run([...argv, '--json'], { stdin: new PassThrough(), stdout: stdout.stream, stderr: capture().stream, env: {}, cwd });
    return JSON.parse(stdout.text());
  };

  it('writes a call as the same command the steps of a failure give', async () => {
    failure = { code: 'failed', message: 'Refused.', calls: [call] };
    const fromFailure = (await runCarrying(['thing', 'connect', '--as', 'helper'])).meta.next[0];
    const { data } = await runCarrying(['probe', '--as', 'helper']);
    expect(data.plain).toEqual(fromFailure);
    expect(data.plain.argv).toEqual(['demo', '--as', 'helper', 'thing', 'create', 'posts', '--replace']);
    expect(data.unbound).toBeNull();
  });

  it('passes its step options on, so a carried flag can be left out', async () => {
    const { data } = await runCarrying(['probe', '--as', 'helper']);
    expect(data.dropped.argv).toEqual(['demo', 'thing', 'create', 'posts', '--replace']);
    expect(data.dropped.why).toBe('Make it again');
  });
});

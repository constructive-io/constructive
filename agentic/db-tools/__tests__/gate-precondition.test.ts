import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type AnyHarnessTool, approvalId, createConfirmGate, createConstructiveGatePolicy, type GateHost, type PlanTarget, recordApproval } from '@agentic-kit/harness';

import * as dbTools from '../src';
import { constructiveDbTools, constructiveGateDeps } from '../src';
import type { RunCommand } from '../src/app-workspace';
import { configureHost } from '../src/host';
import { createRunCodegenTool } from '../src/tools/run-codegen';
import { DATABASE_ID, emptyAnswer, type FakeBackend, type GraphQLAnswer, isDatabaseProbe, projectAnswer, restartFakeBackend, type SeenRequest, startFakeBackend, tenantMetaAnswer, testEndpointHost, writeBinding, writeEndpointsFile } from './fake-backend';

// The review of Milestone 0 (finding H1) ran these two calls: the gate let
// each through with no prompt, and the tool then changed state.

let cwd: string;
let backend: FakeBackend;
let asked: number;

// A host that declines every prompt it is shown.
const decliningHost = (): GateHost => ({
  hasUI: true,
  confirmTool: async () => {
    asked += 1;
    return false;
  },
  notifyToolSkipped: () => undefined,
});

beforeEach(() => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-gate-precondition-'));
  asked = 0;
});
afterEach(async () => {
  rmSync(cwd, { recursive: true, force: true });
  await backend?.close();
  backend = undefined;
});

const bind = () => writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb' } });

describe('a gated call never runs unasked', () => {
  it('asks before create_api_key on a database another account owns', async () => {
    // create_api_key acts on the data plane, where another account's live
    // database serves as it does in the Preview, so its check passes: the gate asks.
    backend = await startFakeBackend(({ query }) => projectAnswer(query, 'OTHER-ACCOUNT') ?? emptyAnswer(query));
    bind();
    writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
    const delivered: string[] = [];
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
      previewToken: async () => ({ accessToken: 'app-user-token', userId: 'U1' }),
      deliverSecret: async (delivery) => {
        delivered.push(delivery.envVar);
      },
    });

    const tool = constructiveDbTools.find((candidate) => candidate.name === 'create_api_key');
    const input = { key_name: 'deploy bot' };
    const result = await createConfirmGate(constructiveGateDeps()).onToolCall(
      { toolName: tool.name, toolCallId: 'tc-1', input },
      decliningHost(),
      cwd,
    );
    // What every adapter does: run the tool only when the gate lets the call through.
    if (!result) await tool.execute(tool.parameters.parse(input), { cwd });

    expect(asked).toBe(1);
    expect(result).toMatchObject({ block: true });
    expect(delivered).toEqual([]);
  });

  it.each([
    ['no database is bound', { userId: 'ME', accessToken: 'account-bearer' }, false, 'not-bound'],
    ['no one is signed in', null, true, 'signed-out'],
  ])('blocks run_codegen before any child process when %s', async (_case, account, bound, code) => {
    configureHost({
      ...testEndpointHost(),
      account: () => account,
      backendConfig: () => ({ apiEndpoint: 'http://127.0.0.1:9/graphql', modulesEndpoint: 'http://127.0.0.1:9/graphql' }),
    });
    if (bound) bind();
    const commands: string[] = [];
    const exec: RunCommand = async (cmd, args) => {
      commands.push(`${cmd} ${args.join(' ')}`);
      return { ok: true, out: '' };
    };

    const blocked = await createConfirmGate(constructiveGateDeps()).onToolCall(
      { toolName: 'run_codegen', toolCallId: 'tc-1', input: {} },
      decliningHost(),
      cwd,
    );
    const result = await createRunCodegenTool(exec).execute({}, { cwd });

    expect(blocked?.failure?.code).toBe(code);
    expect(result.failure).toEqual(blocked.failure);
    expect(asked).toBe(0);
    expect(commands).toEqual([]);
    expect(readdirSync(cwd).filter((name) => name !== '.constructive')).toEqual([]);
  });
});

// What the named things are: the table "posts" (on the control plane and on the app's API) and the template "Blog".
function namedAnswer({ host, query }: SeenRequest): GraphQLAnswer {
  if (host.startsWith('api-mydb.')) return tenantMetaAnswer(query, [{ name: 'Post', query: { all: 'posts' }, inflection: { tableType: 'Post' }, fields: [{ name: 'title', columnName: 'title', type: { gqlType: 'String', isArray: false } }] }]) ?? emptyAnswer(query);
  if (/blueprintTemplates/.test(query)) return { data: { blueprintTemplates: { nodes: [{ id: 'tpl-1', displayName: 'Blog', definition: {} }] } } };
  if (/uniqueConstraints/.test(query)) return { data: { uniqueConstraints: { nodes: [] } } };
  if (/\bfields\b/.test(query)) return { data: { fields: { nodes: [{ id: 'f1', name: 'body', tableId: 't1' }] } } };
  if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ id: 't1', name: 'posts' }] } } };
  return emptyAnswer(query);
}

describe('the plan names what the call acts on', () => {
  const account = { userId: 'ME' };
  const onDatabase = (extra: Partial<PlanTarget> = {}): PlanTarget =>
    ({ kind: 'database', database: { name: 'mydb', id: DATABASE_ID }, apiEndpoint: backend.endpoint(), account, ...extra }) as PlanTarget;
  const onAccount = (extra: Partial<PlanTarget> = {}): PlanTarget =>
    ({ kind: 'account', apiEndpoint: backend.endpoint(), account, ...extra }) as PlanTarget;

  beforeEach(async () => {
    backend = await startFakeBackend((request) => projectAnswer(request.query, 'ME') ?? namedAnswer(request));
    bind();
    writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
      previewToken: async () => ({ accessToken: 'app-user-token', userId: 'U1', email: 'sam@app.test' }),
    });
  });

  it.each<[string, Record<string, unknown>, () => PlanTarget]>([
    ['delete_table', { table_name: 'posts' }, () => onDatabase({ table: { id: 't1', schemaId: 'schema-1' } })],
    ['create_field', { table_name: 'posts', field_name: 'summary', type: 'text' }, () => onDatabase({ table: { id: 't1', schemaId: 'schema-1' } })],
    ['update_field', { table_name: 'posts', field_name: 'body', is_required: true }, () => onDatabase({ table: { id: 't1', schemaId: 'schema-1', fieldId: 'f1' } })],
    ['retype_field', { table_name: 'posts', field_name: 'body', type: 'text' }, () => onDatabase({ table: { id: 't1', schemaId: 'schema-1', fieldId: 'f1' } })],
    ['delete_field', { table_name: 'posts', field_name: 'body' }, () => onDatabase({ table: { id: 't1', schemaId: 'schema-1', fieldId: 'f1' } })],
    ['add_records', { table_name: 'posts', records: [{ title: 'a' }] }, () => onDatabase({ appUserId: 'U1', appUserEmail: 'sam@app.test' })],
    ['delete_template', { templateName: 'Blog' }, () => onAccount()],
    ['provision_database', { database_name: 'next' }, () => onAccount()],
    ['replace_database', { database_name: 'next' }, () => onAccount({ replaces: { name: 'mydb', id: DATABASE_ID } })],
  ])('%s %j: the precondition resolves the target, and the plan carries it', async (name, input, target) => {
    const deps = constructiveGateDeps();

    const ready = await deps.precondition(name, input, cwd);
    const decision = await createConstructiveGatePolicy(deps).resolvePrompt({ toolName: name, toolCallId: 'tc-1', input }, cwd);

    expect(ready).toEqual({ kind: 'ready', target: target(), input });
    expect(decision).toMatchObject({ kind: 'ask', prompt: { target: target() }, input });
  });

  it.each([
    ['delete_table', { table_name: 'posts' }, false],
    ['delete_table', { table_name: 'posts' }, true],
    ['delete_field', { table_name: 'posts', field_name: 'body' }, false],
    ['delete_field', { table_name: 'posts', field_name: 'body' }, true],
  ] as const)('%s %j changes only what the person approved (replaced while the plan was open: %s)', async (name, input, replaced) => {
    let tableId = 'original';
    backend = await restartFakeBackend(backend, ({ query }) => {
      if (/mutation/.test(query)) return { data: { deleteTable: { table: { id: tableId } }, deleteField: { field: { id: `body-of-${tableId}` } } } };
      if (/uniqueConstraints/.test(query)) return { data: { uniqueConstraints: { nodes: [] } } };
      if (/\bfields\b/.test(query)) return { data: { fields: { nodes: [{ id: `body-of-${tableId}`, name: 'body', tableId }] } } };
      if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ name: 'posts', id: tableId }] } } };
      return projectAnswer(query, 'ME') ?? emptyAnswer(query);
    }, (next) => writeEndpointsFile(cwd, next.endpoint('api-mydb.localhost')));
    const tool = constructiveDbTools.find((candidate) => candidate.name === name)!;
    const event = { toolName: tool.name, toolCallId: `${name}-1`, input: { ...input } };
    const blocked = await createConfirmGate(constructiveGateDeps()).onToolCall(event, {
      ...decliningHost(),
      confirmTool: async () => {
        if (replaced) tableId = 'replacement';
        return true;
      },
    }, cwd);
    const result = await tool.execute(event.input, { cwd, toolCallId: event.toolCallId });
    expect(blocked).toBeUndefined();
    expect(result.failure?.code).toBe(replaced ? 'plan-changed' : undefined);
    expect(backend.requests.some(({ query }) => /mutation/.test(query))).toBe(!replaced);
  });

  it('exports each tool that changes something only as the one that checks its approval at apply', () => {
    const served = new Set<unknown>(constructiveDbTools);
    const changes = Object.entries(dbTools).filter(([, value]) => typeof value === 'object' && value !== null && 'execute' in value && (value as AnyHarnessTool).effect !== 'read');
    expect(changes.length).toBeGreaterThan(10);
    expect(changes.filter(([, tool]) => !served.has(tool)).map(([name]) => name)).toEqual([]);
  });

  it('runs an approved call whose host sends a key it leaves out as null', async () => {
    backend = await restartFakeBackend(backend, ({ query }) => {
      if (/mutation/.test(query)) return { data: { createField: { field: { id: 'title-of-posts', name: 'title' } } } };
      if (/uniqueConstraints/.test(query)) return { data: { uniqueConstraints: { nodes: [] } } };
      if (/\bfields\b/.test(query)) return { data: { fields: { nodes: [] } } };
      if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ name: 'posts', id: 'original' }] } } };
      return projectAnswer(query, 'ME') ?? emptyAnswer(query);
    }, (next) => writeEndpointsFile(cwd, next.endpoint('api-mydb.localhost')));
    const tool = constructiveDbTools.find(({ name }) => name === 'create_field')!;
    const event = { toolName: tool.name, toolCallId: 'create-1', input: { table_name: 'posts', field_name: 'title', type: 'text', is_unique: null as boolean | null } };
    const approved = await createConfirmGate(constructiveGateDeps()).onToolCall(event, { ...decliningHost(), confirmTool: async () => true }, cwd);

    const result = await tool.execute(tool.parameters.parse(event.input), { cwd, toolCallId: event.toolCallId });

    expect(approved).toBeUndefined();
    expect(result.failure).toBeUndefined();
    expect(backend.requests.some(({ query }) => /mutation/.test(query))).toBe(true);
  });

  it('deletes the table a host approved through its own approval channel', async () => {
    backend = await restartFakeBackend(backend, ({ query }) => {
      if (/mutation/.test(query)) return { data: { deleteTable: { table: { id: 'original' } } } };
      if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ name: 'posts', id: 'original' }] } } };
      return projectAnswer(query, 'ME') ?? emptyAnswer(query);
    }, (next) => writeEndpointsFile(cwd, next.endpoint('api-mydb.localhost')));
    const tool = constructiveDbTools.find(({ name }) => name === 'delete_table')!;
    const event = { toolName: tool.name, toolCallId: 'delete-2', input: { table_name: 'posts' } };
    const policy = createConstructiveGatePolicy(constructiveGateDeps());
    const decision = await policy.resolvePrompt(event, cwd);
    if (decision.kind !== 'ask') throw new Error('expected a card');
    recordApproval(event.toolCallId, cwd, { id: approvalId({ action: tool.name, input: event.input, cwd, plan: decision.prompt }), gate: policy });

    const result = await tool.execute(event.input, { cwd, toolCallId: event.toolCallId });

    expect(result.failure).toBeUndefined();
    expect(backend.requests.some(({ query }) => /mutation/.test(query))).toBe(true);
  });

  it('refuses to delete a table replaced after the approval was rechecked', async () => {
    let lookups = 0;
    backend = await restartFakeBackend(backend, ({ query }) => {
      if (/\btables\b/.test(query)) {
        // Each check reads the table by its name, and then all tables for the rules that read it.
        if (!/\buseRls\b/.test(query)) lookups += 1;
        return { data: { tables: { nodes: [{ name: 'posts', id: lookups <= 2 ? 'original' : 'replacement' }] } } };
      }
      return projectAnswer(query, 'ME') ?? emptyAnswer(query);
    }, (next) => writeEndpointsFile(cwd, next.endpoint('api-mydb.localhost')));
    const tool = dbTools.deleteTableTool;
    const event = { toolName: tool.name, toolCallId: 'delete-replaced', input: { table_name: 'posts' } };
    const blocked = await createConfirmGate(constructiveGateDeps()).onToolCall(
      event, { ...decliningHost(), confirmTool: async () => true }, cwd,
    );

    expect(blocked).toBeUndefined();
    const result = await tool.execute(event.input, { cwd, toolCallId: event.toolCallId });

    expect(lookups).toBe(3);
    expect(result.failure?.message).toBe('The current table and project do not match the approved delete target.');
    expect(backend.requests.some(({ query }) => /mutation/.test(query))).toBe(false);
  });

  it('plans saved template access using the schema where each table will be created', async () => {
    backend = await restartFakeBackend(backend, (request) => {
      if (/blueprintTemplates/.test(request.query)) return {
        data: { blueprintTemplates: { nodes: [{ id: 'tpl-1', definition: { tables: [{
          table_name: 'posts',
          schema_name: 'app_private',
          policies: [{ $type: 'AuthzAllowAll', privileges: ['select'] }],
          grants: [{ roles: ['authenticated'], privileges: [['select', '*']] }],
          use_rls: false,
        }] } }] } },
      };
      if (/schemas/.test(request.query)) return { data: { schemas: { nodes: [
        { id: 'schema-1', name: 'app_public' }, { id: 'schema-2', name: 'app_private' },
      ] } } };
      if (/\btables\b/.test(request.query)) {
        const schema = JSON.stringify(request.variables).includes('schema-2');
        return { data: { tables: { nodes: schema ? [] : [{ name: 'posts' }] } } };
      }
      return projectAnswer(request.query, 'ME') ?? emptyAnswer(request.query);
    }, (next) => writeEndpointsFile(cwd, next.endpoint('api-mydb.localhost')));
    const decision = await createConstructiveGatePolicy(constructiveGateDeps()).resolvePrompt({
      toolName: 'apply_template', toolCallId: 'template-1', input: { templateName: 'Blog' },
    }, cwd);
    expect(decision).toMatchObject({ kind: 'ask', prompt: { access: [{ table: 'posts', schema: 'app_private' }] } });
    if (decision.kind !== 'ask') return;
    expect(decision.prompt.message).toContain('+ posts (schema app_private)');
    expect(decision.prompt.message).toContain('select to authenticated');
    expect(decision.prompt.message).not.toContain('Row security is off');
    expect(decision.prompt.message).toContain('the backend turns row security on for a table that has rules');
  });
});

// What the backend answers when the sign-in has ended: each public code that means it, and an HTTP 401 with no code.
const refusedWith = (code: string, message: string): GraphQLAnswer => ({ data: null, errors: [{ message, extensions: { code, class: 'public' } }] });
const SIGNED_OUT_ANSWERS: Array<[string, GraphQLAnswer]> = [
  ['UNAUTHENTICATED', refusedWith('UNAUTHENTICATED', 'Unauthenticated.')],
  ['NOT_AUTHENTICATED', refusedWith('NOT_AUTHENTICATED', 'Not authenticated.')],
  ['USER_NOT_AUTHENTICATED', refusedWith('USER_NOT_AUTHENTICATED', 'You must be signed in to do that.')],
  ['an HTTP 401', { status: 401, data: null, errors: [{ message: 'Unauthorized' }] }],
];

describe('a refused sign-in is signed-out, whatever request it answers', () => {
  const signedInHost = () =>
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
    });

  it.each(SIGNED_OUT_ANSWERS)('describe_schema: the database check passes, and the schema read answers %s', async (_case, refused) => {
    backend = await startFakeBackend((request) => (/schemas/.test(request.query) ? refused : (projectAnswer(request.query, 'ME') ?? namedAnswer(request))));
    writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
    signedInHost();
    bind();
    const describe = constructiveDbTools.find((tool) => tool.name === 'describe_schema');

    const result = await describe.execute({}, { cwd });
    const ready = await constructiveGateDeps().precondition('describe_schema', {}, cwd);

    expect(backend.requests.map((request) => (isDatabaseProbe(request.query) ? 'probe' : /schemas/.test(request.query) ? 'schema' : 'other')).slice(0, 2)).toEqual(['probe', 'schema']);
    expect(result.failure).toMatchObject({ code: 'signed-out' });
    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'signed-out' } });
  });

  it.each(SIGNED_OUT_ANSWERS.filter(([name]) => name.endsWith('NOT_AUTHENTICATED')))('the database check itself answers %s', async (_case, refused) => {
    backend = await startFakeBackend((request) => (isDatabaseProbe(request.query) ? refused : (projectAnswer(request.query, 'ME') ?? namedAnswer(request))));
    writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
    signedInHost();
    bind();

    const ready = await constructiveGateDeps().precondition('describe_schema', {}, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'signed-out' } });
  });
});

describe('the account a plan names', () => {
  it('names the agent the person acts as, for a change to the database and for a new one', async () => {
    const agent = { name: 'shop', principalId: 'p-1' };
    backend = await startFakeBackend((request) => projectAnswer(request.query, 'ME') ?? namedAnswer(request));
    writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', email: 'me@example.com', accessToken: 'agent-bearer', agent }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
    });
    bind();

    const deps = constructiveGateDeps();
    const onTable = await deps.precondition('delete_table', { table_name: 'posts' }, cwd);
    const newDatabase = await deps.precondition('provision_database', { database_name: 'next' }, cwd);

    expect(onTable).toMatchObject({ kind: 'ready', target: { account: { userId: 'ME', email: 'me@example.com', agent } } });
    expect(newDatabase).toMatchObject({ kind: 'ready', target: { account: { userId: 'ME', email: 'me@example.com', agent } } });
  });

  it('carries the email the host gives beside the user id', async () => {
    backend = await startFakeBackend((request) => projectAnswer(request.query, 'ME') ?? namedAnswer(request));
    writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', email: 'me@example.com', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
    });
    bind();

    const deps = constructiveGateDeps();
    const onTable = await deps.precondition('delete_table', { table_name: 'posts' }, cwd);
    const newDatabase = await deps.precondition('provision_database', { database_name: 'next' }, cwd);

    expect(onTable).toMatchObject({ kind: 'ready', target: { account: { userId: 'ME', email: 'me@example.com' } } });
    expect(newDatabase).toMatchObject({ kind: 'ready', target: { account: { userId: 'ME', email: 'me@example.com' } } });
  });
});

import { z } from 'zod';

import { approvalId, recordApproval, requireApproval } from '../src/gating/approval';
import { ConfirmGate, ConfirmGateDeps, createConfirmGate, GateHost } from '../src/gating/confirm-gate';
import { createConstructiveGatePolicy, type GateReadiness } from '../src/gating/constructive-policy';
import { createDeclineGuard } from '../src/gating/decline-guard';
import type { GatePolicy } from '../src/gating/policy';
import type { PlanRule, PlanTableAccess, PlanTarget } from '../src/gating/preview';
import { buildConfirmPrompt } from '../src/gating/prompts';
import { defineHarnessTool, type ToolEffect, type ToolFailure } from '../src/tools/tool';

// What the precondition resolved: the bound database of the directory, and a new database's backend and account.
const TARGET: PlanTarget = {
  kind: 'database',
  database: { name: 'shop', id: '019a1d47-5c2e-7a1b-8f00-112233445566' },
  apiEndpoint: 'http://api.localhost:3000/graphql',
  account: { userId: 'user-1' },
};
const NEW_DATABASE: PlanTarget = { kind: 'account', apiEndpoint: 'http://api.localhost:3000/graphql', account: { userId: 'user-1' } };
// A fake check that takes the input as it is, the way a tool's parse leaves input it does not change.
const ready = (input: Record<string, unknown> | undefined): GateReadiness => ({ kind: 'ready', target: TARGET, input });

type Harness = {
  gate: ConfirmGate;
  host: GateHost;
  confirmCalls: () => number;
  skipNotices: () => string[];
  setApproved: (value: boolean) => void;
};

// The effects the db tools these cases call declare; db-tools checks the real
// tools against the policy.
const EFFECTS: Record<string, ToolEffect> = {
  provision_database: 'write',
  delete_table: 'destructive',
  add_records: 'write',
  create_api_key: 'write',
  describe_schema: 'read',
};

function createHarness(deps?: Partial<ConfirmGateDeps>): Harness {
  let confirmCount = 0;
  let approved = false;
  const notified: string[] = [];
  const host: GateHost = {
    hasUI: true,
    confirmTool: async () => {
      confirmCount += 1;
      return approved;
    },
    notifyToolSkipped: (toolCallId) => {
      notified.push(toolCallId);
    },
  };
  const gateDeps: ConfirmGateDeps = {
    effectOf: (toolName) => EFFECTS[toolName],
    precondition: async (_toolName, input) => ready(input),
    resolveTemplatePreview: async () => undefined,
    ...deps,
  };
  return {
    gate: createConfirmGate(gateDeps),
    host,
    confirmCalls: () => confirmCount,
    skipNotices: () => notified,
    setApproved: (value) => {
      approved = value;
    },
  };
}

const CWD = '/tmp/project';

function call(toolName: string, toolCallId: string, input: Record<string, unknown>) {
  return { toolName, toolCallId, input };
}

describe('confirm gate: declines are respected', () => {
  it('declining once, then re-issuing the same call, blocks without a second prompt', async () => {
    const { gate, host, confirmCalls, skipNotices } = createHarness();
    const input = { projectName: 'demo', region: 'us' };

    const first = await gate.onToolCall(call('provision_database', 'tc-1', input), host, CWD);
    expect(first?.block).toBe(true);
    expect(first?.reason).toMatch(/declined it/);
    expect(confirmCalls()).toBe(1);

    // Same call with keys in a different order is still the same call.
    const retry = await gate.onToolCall(
      call('provision_database', 'tc-2', { region: 'us', projectName: 'demo' }),
      host,
      CWD
    );
    expect(retry?.block).toBe(true);
    expect(retry?.reason).toMatch(/already declined/);
    expect(confirmCalls()).toBe(1);
    expect(skipNotices()).toEqual(['tc-2']);
  });

  it('a call with different arguments prompts normally after a decline', async () => {
    const { gate, host, confirmCalls } = createHarness();
    await gate.onToolCall(call('provision_database', 'tc-1', { projectName: 'demo' }), host, CWD);
    expect(confirmCalls()).toBe(1);

    const other = await gate.onToolCall(
      call('provision_database', 'tc-2', { projectName: 'other' }),
      host,
      CWD
    );
    expect(other?.block).toBe(true);
    expect(confirmCalls()).toBe(2);
  });

  it('a new agent run clears the decline and prompts again', async () => {
    const { gate, host, confirmCalls, setApproved } = createHarness();
    const input = { projectName: 'demo' };
    await gate.onToolCall(call('provision_database', 'tc-1', input), host, CWD);
    expect(confirmCalls()).toBe(1);

    gate.onAgentStart();
    setApproved(true);
    const afterReset = await gate.onToolCall(call('provision_database', 'tc-2', input), host, CWD);
    expect(afterReset).toBeUndefined();
    expect(confirmCalls()).toBe(2);
  });

  it('an approved mutation clears earlier declines so they re-prompt', async () => {
    const { gate, host, confirmCalls, setApproved } = createHarness();
    const declinedInput = { projectName: 'demo' };
    await gate.onToolCall(call('provision_database', 'tc-1', declinedInput), host, CWD);
    expect(confirmCalls()).toBe(1);

    setApproved(true);
    const approvedOther = await gate.onToolCall(
      call('provision_database', 'tc-2', { projectName: 'other' }),
      host,
      CWD
    );
    expect(approvedOther).toBeUndefined();
    expect(confirmCalls()).toBe(2);

    const reprompted = await gate.onToolCall(
      call('provision_database', 'tc-3', declinedInput),
      host,
      CWD
    );
    expect(reprompted).toBeUndefined();
    expect(confirmCalls()).toBe(3);
  });

  it('guards gated non-bootstrap tools too', async () => {
    const { gate, host, confirmCalls } = createHarness();
    const input = { tableName: 'users' };

    const first = await gate.onToolCall(call('delete_table', 'tc-1', input), host, CWD);
    expect(first?.block).toBe(true);
    expect(first?.reason).toMatch(/declined it/);
    expect(confirmCalls()).toBe(1);

    const retry = await gate.onToolCall(call('delete_table', 'tc-2', input), host, CWD);
    expect(retry?.block).toBe(true);
    expect(retry?.reason).toMatch(/already declined/);
    expect(confirmCalls()).toBe(1);
  });

  it('blocks a call whose precondition fails with that failure, and never asks', async () => {
    const failure: ToolFailure = {
      code: 'not-bound',
      message: 'No .env found in the project.',
      hint: 'Provision a Constructive database first, then retry.',
    };
    const { gate, host, confirmCalls } = createHarness({ precondition: async () => ({ kind: 'blocked', failure }) });
    const headless: GateHost = { ...host, hasUI: false };

    for (const target of [host, headless]) {
      const result = await gate.onToolCall(call('add_records', 'tc-1', { table_name: 't' }), target, CWD);
      expect(result).toEqual({
        block: true,
        reason: 'No .env found in the project. Provision a Constructive database first, then retry.',
        failure,
      });
    }
    expect(confirmCalls()).toBe(0);
  });

  it('checks the precondition of the call it gates', async () => {
    const seen: unknown[] = [];
    const { gate, host } = createHarness({
      precondition: async (toolName, input, cwd) => {
        seen.push([toolName, input, cwd]);
        return ready(input);
      },
    });
    await gate.onToolCall(call('delete_table', 'tc-1', { table_name: 'posts' }), host, CWD);
    await gate.onToolCall(call('describe_schema', 'tc-2', {}), host, CWD);
    expect(seen).toEqual([['delete_table', { table_name: 'posts' }, CWD]]);
  });

  it('puts what the precondition resolved into the plan as its target, and shows it to the host', async () => {
    const DELETE_POSTS = ['- posts  the table and all its rows', '! This cannot be undone.'].join('\n');
    const policy = createConstructiveGatePolicy({
      effectOf: (toolName) => EFFECTS[toolName],
      precondition: async (_toolName, input) => ready(input),
      resolveTemplatePreview: async () => undefined,
    });
    const decision = await policy.resolvePrompt(call('delete_table', 'tc-1', { table_name: 'posts' }), CWD);
    expect(decision).toEqual({
      kind: 'ask',
      prompt: { title: 'Delete table posts', message: DELETE_POSTS, target: TARGET },
      input: { table_name: 'posts' },
    });

    const shown: unknown[][] = [];
    const { gate, host } = createHarness();
    await gate.onToolCall(call('delete_table', 'tc-2', { table_name: 'posts' }), {
      ...host,
      confirmTool: async (...args) => {
        shown.push(args);
        return false;
      },
    }, CWD);
    expect(shown).toEqual([['tc-2', 'Delete table posts', DELETE_POSTS, undefined, TARGET]]);
  });

  it('blocks mutating tools when no confirmation UI is available', async () => {
    const { gate, confirmCalls } = createHarness();
    const headless: GateHost = {
      hasUI: false,
      confirmTool: async () => true,
      notifyToolSkipped: () => undefined,
    };
    const result = await gate.onToolCall(call('delete_table', 'tc-1', {}), headless, CWD);
    expect(result?.block).toBe(true);
    expect(result?.reason).toMatch(/no confirmation UI/);
    expect(confirmCalls()).toBe(0);
  });

  it('lets a read call through without a prompt', async () => {
    const { gate, host, confirmCalls } = createHarness();
    const result = await gate.onToolCall(call('describe_schema', 'tc-1', {}), host, CWD);
    expect(result).toBeUndefined();
    expect(confirmCalls()).toBe(0);
  });
});

describe('confirm gate: the Constructive policy gates by effect', () => {
  it('gates write and destructive calls, and lets a read through', async () => {
    const effects: Record<string, ToolEffect> = { shell: 'destructive', note: 'write', list: 'read' };
    const { gate, host, confirmCalls } = createHarness({ effectOf: (toolName) => effects[toolName] });

    expect((await gate.onToolCall(call('shell', 'tc-1', { command: 'rm -rf /' }), host, CWD))?.block).toBe(true);
    expect((await gate.onToolCall(call('note', 'tc-2', { text: 'hi' }), host, CWD))?.block).toBe(true);
    expect(await gate.onToolCall(call('list', 'tc-3', {}), host, CWD)).toBeUndefined();
    expect(confirmCalls()).toBe(2);
  });

  it('leaves a tool it has no effect for ungated', async () => {
    const { gate, host, confirmCalls } = createHarness({
      effectOf: () => undefined,
    });
    expect(await gate.onToolCall(call('delete_table', 'tc-1', {}), host, CWD)).toBeUndefined();
    expect(confirmCalls()).toBe(0);
  });

  it('applies the decline guard and headless block to every gated call', async () => {
    const { gate, host, confirmCalls, skipNotices } = createHarness({
      effectOf: () => 'write',
    });
    const input = { command: 'git push --force' };

    await gate.onToolCall(call('shell', 'tc-1', input), host, CWD);
    const retry = await gate.onToolCall(call('shell', 'tc-2', input), host, CWD);
    expect(retry?.reason).toMatch(/already declined/);
    expect(confirmCalls()).toBe(1);
    expect(skipNotices()).toEqual(['tc-2']);

    const headless: GateHost = {
      hasUI: false,
      confirmTool: async () => true,
      notifyToolSkipped: () => undefined,
    };
    const blocked = await gate.onToolCall(call('shell', 'tc-3', {}), headless, CWD);
    expect(blocked?.reason).toMatch(/no confirmation UI/);
  });
});

describe('confirm gate: a host can supply its own policy', () => {
  // What a remote coding host wants: gate the shell, and only when the command
  // is destructive. Nothing Constructive-specific, no project context.
  function createShellHostHarness() {
    let confirmed: { title: string; message: string } | undefined;
    const host: GateHost = {
      hasUI: true,
      confirmTool: async (_toolCallId, title, message) => {
        confirmed = { title, message };
        return false;
      },
      notifyToolSkipped: () => undefined,
    };
    const commandOf = (input: Record<string, unknown> | undefined) =>
      typeof input?.command === 'string' ? input.command : '';
    const policy: GatePolicy = {
      isGated: (event) => event.toolName === 'bash' && /rm -rf|push --force/.test(commandOf(event.input)),
      resolvePrompt: async (event, cwd) => ({
        kind: 'ask',
        prompt: { title: 'Run a destructive command?', message: `Allow \`${commandOf(event.input)}\`?`, target: { kind: 'workspace', cwd } },
        input: event.input,
      }),
    };
    return { gate: createConfirmGate({ policy }), host, confirmed: () => confirmed };
  }

  it('gates the host\'s tool and ignores the Constructive policy', async () => {
    const { gate, host, confirmed } = createShellHostHarness();

    const gated = await gate.onToolCall(call('bash', 'tc-1', { command: 'rm -rf /src' }), host, CWD);
    expect(gated?.block).toBe(true);
    expect(gated?.reason).toMatch(/declined it/);
    expect(confirmed()?.title).toBe('Run a destructive command?');
    expect(confirmed()?.message).toContain('rm -rf /src');

    // delete_table is destructive, but this host's policy never gates it.
    expect(
      await gate.onToolCall(call('delete_table', 'tc-2', { table_name: 'users' }), host, CWD)
    ).toBeUndefined();
  });

  it('leaves a call its policy does not gate alone', async () => {
    const { gate, host, confirmed } = createShellHostHarness();
    expect(
      await gate.onToolCall(call('bash', 'tc-1', { command: 'ls -la' }), host, CWD)
    ).toBeUndefined();
    expect(confirmed()).toBeUndefined();
  });

  it('still applies the decline memory and the headless block', async () => {
    const { gate, host } = createShellHostHarness();
    const input = { command: 'git push --force' };

    await gate.onToolCall(call('bash', 'tc-1', input), host, CWD);
    const retry = await gate.onToolCall(call('bash', 'tc-2', input), host, CWD);
    expect(retry?.reason).toMatch(/already declined/);

    const headless: GateHost = {
      hasUI: false,
      confirmTool: async () => true,
      notifyToolSkipped: () => undefined,
    };
    const blocked = await gate.onToolCall(
      call('bash', 'tc-3', { command: 'rm -rf /src' }),
      headless,
      CWD
    );
    expect(blocked?.reason).toMatch(/no confirmation UI/);
  });
});

describe('decline guard canonicalization', () => {
  it('treats nested key order as equivalent and clears per run', () => {
    const guard = createDeclineGuard();
    guard.recordDecline('t', { a: { x: 1, y: [1, 2] }, b: 'z' });
    expect(guard.checkRetry('t', { b: 'z', a: { y: [1, 2], x: 1 } })).toMatch(/already declined/);
    expect(guard.checkRetry('t', { b: 'z', a: { y: [2, 1], x: 1 } })).toBeNull();
    guard.clear();
    expect(guard.checkRetry('t', { a: { x: 1, y: [1, 2] }, b: 'z' })).toBeNull();
  });
});

describe('buildConfirmPrompt', () => {
  // The access the precondition resolved: one sentence per rule.
  const OWNER: PlanRule = { $type: 'AuthzDirectOwner', privileges: ['select', 'update'], permissive: true, policy_role: 'authenticated', words: 'The person the row names in owner_id.' };
  const ALL: PlanRule = { $type: 'AuthzAllowAll', privileges: ['select'], permissive: true, policy_role: 'anonymous', words: 'Everyone, for every row.' };
  const GRANTS = ['select, insert, update and delete to authenticated'];
  const created = (table: string, rules: PlanRule[], findings: PlanTableAccess['findingsAdded'] = []): PlanTableAccess => ({
    table,
    after: { rules, grants: GRANTS, rowSecurity: true },
    findingsAdded: findings,
    findingsRemoved: [],
  });
  const ACCESS: PlanTableAccess[] = [
    created('contacts', [OWNER], [{ id: 'bare-owner', level: 'high', summary: 'A removed member keeps their rows.' }]),
    { ...created('notes', [ALL]), schema: 'app_private' },
  ];

  it('says which tables are made, with their fields and each rule they get in words', () => {
    const prompt = buildConfirmPrompt(
      'provision_blueprint',
      {
        name: 'crm',
        definition: {
          tables: [
            {
              table_name: 'contacts',
              fields: [{ name: 'email', type: 'email', is_required: true }, { name: 'phone', type: 'text' }],
              policies: [{ $type: 'AuthzDirectOwner' }, { $type: 'AuthzNotReadOnly' }],
            },
            { table_name: 'notes', schema_name: 'app_private', policies: [{ $type: 'AuthzAllowAll' }] },
          ],
          relations: [{ source_table: 'contacts', target_table: 'orgs' }],
        },
      },
      { target: TARGET, access: ACCESS },
    );
    expect(prompt.title).toBe('Add 2 tables');
    expect(prompt.message).toBe(
      [
        '+ contacts',
        '    email  email  required',
        '    phone  text',
        '    rule   select update  The person the row names in owner_id.',
        '    grant  select, insert, update and delete to authenticated',
        '    ! finding (high): A removed member keeps their rows.',
        '+ notes (schema app_private)',
        '    (no fields)',
        '    rule   select  Everyone, for every row. (role anonymous)',
        '    grant  select, insert, update and delete to authenticated',
        '+ link  contacts -> orgs',
      ].join('\n'),
    );
    expect(prompt.access).toEqual(ACCESS);
    expect(prompt.preview).toEqual({
      kind: 'blueprint',
      tables: [
        {
          name: 'contacts',
          fields: [
            { name: 'email', type: 'email', isRequired: true, defaultValue: null },
            { name: 'phone', type: 'text', isRequired: false, defaultValue: null },
          ],
          policies: ['AuthzDirectOwner', 'AuthzNotReadOnly'],
          relationCount: 1,
        },
        { name: 'notes', fields: [], policies: ['AuthzAllowAll'], relationCount: 0 },
      ],
    });
  });

  it('says a new database is bound to the directory, and nothing it does not do', () => {
    const prompt = buildConfirmPrompt('provision_database', { database_name: 'shop' }, { target: NEW_DATABASE });
    expect(prompt).toEqual({
      title: 'Create database shop',
      message: ['+ database  shop', '+ binding   this directory uses shop'].join('\n'),
      target: NEW_DATABASE,
    });
  });

  it('shows the correct access for same-named tables in different schemas', () => {
    const prompt = buildConfirmPrompt('provision_blueprint', { definition: { tables: [
      { table_name: 'posts' }, { table_name: 'posts', schema_name: 'app_private' },
    ] } }, { target: TARGET, access: [
      created('posts', [OWNER]), { ...created('posts', [ALL]), schema: 'app_private' },
    ] });
    const [defaultSchema, privateSchema] = prompt.message.split('+ posts (schema app_private)');
    expect(defaultSchema).toContain(OWNER.words);
    expect(defaultSchema).not.toContain(ALL.words);
    expect(privateSchema).toContain(ALL.words);
    expect(privateSchema).not.toContain(OWNER.words);
  });

  it('names the table of a module a blueprint attaches realtime to, and what realtime makes', () => {
    const module = { type: 'notifications', scope: 'app', table: 'notifications' };
    const attach = { module, nodes: [{ $type: 'DataRealtime', data: { subscriber_table_name: 'notification_feed', operations: ['INSERT', 'UPDATE'] } }] };

    const prompt = buildConfirmPrompt('provision_blueprint', { definition: { tables: [{ module, nodes: ['DataRealtime'] }] } }, { target: TARGET });
    expect(prompt.title).toBe('Change notifications of the notifications module (scope app)');
    expect(prompt.message).not.toContain('?');
    expect(prompt.message).toContain('~ notifications of the notifications module (scope app)');
    expect(prompt.message).toContain('+ realtime  the realtime module, unless the database has it');
    expect(prompt.message).toContain('+ realtime  a subscriber table');
    expect(prompt.message).toContain('+ realtime  3 triggers (INSERT, UPDATE, DELETE)');
    expect(prompt.preview).toBeUndefined();

    const mixed = buildConfirmPrompt('provision_blueprint', { definition: { tables: [{ table_name: 'posts', nodes: ['DataRealtime'] }, attach] } }, { target: TARGET });
    expect(mixed.title).toBe('Add 1 table and change notifications of the notifications module (scope app)');
    expect(mixed.message).toContain('+ realtime  the subscriber table posts_subscriber');
    expect(mixed.message).toContain('+ realtime  the subscriber table notification_feed');
    expect(mixed.message).toContain('+ realtime  2 triggers (INSERT, UPDATE)');
    expect(mixed.preview).toMatchObject({ kind: 'blueprint', tables: [{ name: 'posts' }] });

    const relation = { $type: 'RelationManyToMany', source_table: 'posts', target_table: 'tags', junction_table_name: 'post_tags', nodes: ['DataRealtime'] };
    const junction = buildConfirmPrompt('provision_blueprint', { definition: { tables: [], relations: [relation] } }, { target: TARGET });
    expect(junction.message).toContain('+ realtime  the subscriber table post_tags_subscriber');
  });

  it('says what each key of the provisions of a module entry gives its table: fields, nodes, realtime, and rules only when it gives them', () => {
    const entry = {
      module: { type: 'notifications', scope: 'app' },
      provisions: {
        notifications: { nodes: ['DataRealtime', { $type: 'DataRealtime', data: { subscriber_table_name: '', operations: ['INSERT'] } }], fields: [{ name: 'topic', type: { name: 'text' } }, { name: 'tags', type: { name: 'citext', schema: 'public', array_dimensions: 1 } }, { name: 'price', type: { name: 'numeric', args: [10, 2] } }] },
        digests: { policies: [] as unknown[], grants: [] as unknown[] },
        receipts: { policies: [{ $type: 'AuthzAllowAll' }] },
        preferences: { policies: [{ $type: 'AuthzAllowAll' }], grants: [{ roles: ['authenticated'], privileges: [['select', '*']] }] },
      },
    };

    const prompt = buildConfirmPrompt('provision_blueprint', { definition: { tables: [entry] } }, { target: TARGET });
    const [before, preferences] = prompt.message.split('~ preferences');
    const [notifications, receipts] = before.split('~ receipts');

    expect(prompt.title).toBe('Change the notifications module (scope app)');
    expect(notifications).toContain('~ the notifications module (scope app)');
    expect(notifications).toContain('~ notifications');
    expect(notifications).toMatch(/\+ topic +text/);
    expect(notifications).toContain('nodes  DataRealtime, DataRealtime');
    expect(notifications).toContain('+ realtime  a subscriber table');
    expect(notifications).toContain('+ realtime  3 triggers (INSERT, UPDATE, DELETE)');
    expect(notifications).toContain('+ realtime  1 trigger (INSERT)');
    expect(notifications).toMatch(/\+ tags +public\.citext\[\]/);
    expect(notifications).toMatch(/\+ price +numeric\(10, 2\)/);
    expect(notifications).not.toContain('replace');
    expect(preferences).toContain('rule  AuthzAllowAll');
    expect(preferences).toContain('+ 1 grant');
    expect(preferences).toContain('the rules and grants given replace those the module installed');
    expect(preferences).not.toContain('realtime');
    expect(receipts).toContain('the rules given replace those the module installed');
  });

  it('marks a changed rule even when the prose stays the same', () => {
    const before = created('posts', [{ ...OWNER, comparisonKey: 'before' }]).after;
    const access = { ...created('posts', [{ ...OWNER, comparisonKey: 'after' }]), before };
    const prompt = buildConfirmPrompt('set_access', { table_name: 'posts' }, { target: TARGET, access: [access] });
    expect(prompt.message).toMatch(/\+ +rule/);
    expect(prompt.message).toMatch(/- +rule/);
  });

  it('says a replacement binds a new, empty database, and the old one keeps its data', () => {
    const replacing: PlanTarget = { ...NEW_DATABASE, kind: 'account', replaces: { name: 'shop', id: 'db-old' } };
    const prompt = buildConfirmPrompt('replace_database', { database_name: 'shop' }, { target: replacing });
    expect(prompt).toEqual({
      title: 'Replace the database of this directory',
      message: [
        '+ database  shop (empty)',
        '~ binding   shop (db-old) -> shop',
        '= shop (db-old) keeps its data. This directory stops using it.',
      ].join('\n'),
      target: replacing,
    });
  });

  it('lists the changes of update_field, and says a type change converts the data', () => {
    const update = buildConfirmPrompt('update_field', {
      table_name: 'posts',
      field_name: 'title',
      new_name: 'headline',
      is_required: true,
      is_unique: false,
    }, { target: TARGET });
    expect(update.message).toBe('~ posts.title  rename -> headline; required; not unique');
    const retype = buildConfirmPrompt('retype_field', { table_name: 'posts', field_name: 'title', type: 'citext' }, { target: TARGET });
    expect(retype.title).toBe('Change the type of posts.title');
    expect(retype.message).toBe(['~ posts.title  -> citext', '! A value that does not convert fails the change or is lost.'].join('\n'));
  });

  it('says the rules of add_policies after and now, a limit as a limit, and the findings', () => {
    const limit: PlanRule = { $type: 'AuthzNotReadOnly', privileges: ['update'], permissive: false, policy_role: 'authenticated', words: 'Members who are not read-only.' };
    const access: PlanTableAccess = {
      table: 'posts',
      before: { rules: [], grants: GRANTS, rowSecurity: true },
      after: { rules: [OWNER, limit], grants: GRANTS, rowSecurity: true },
      findingsAdded: [
        { id: 'bare-owner', level: 'high', summary: 'A removed member keeps their rows.' },
        { id: 'required-column-not-set', level: 'medium', summary: 'A required column is left from a rule the table no longer has.', columns: ['entity_id'] },
      ],
      findingsRemoved: [{ id: 'no-policy', level: 'medium', summary: 'No one can read the rows.' }],
    };
    const prompt = buildConfirmPrompt(
      'add_policies',
      { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner', privileges: ['select', 'update'] }] },
      { target: TARGET, access: [access] },
    );
    expect(prompt.title).toBe('Add 1 rule to posts');
    expect(prompt.preview).toEqual({ kind: 'policies', tableName: 'posts', policies: ['AuthzDirectOwner'] });
    expect(prompt.message).toBe(
      [
        '~ posts',
        '    +  rule   select update  The person the row names in owner_id.',
        '    +  limit  update         Members who are not read-only.',
        '    =  grant  select, insert, update and delete to authenticated',
        '    ! finding (high): A removed member keeps their rows.',
        '    ! finding (medium): A required column is left from a rule the table no longer has. Column: entity_id.',
        '    - finding: No one can read the rows.',
      ].join('\n'),
    );
  });

  it('says when the rules stay, when the grants change and when row security turns on', () => {
    const access: PlanTableAccess = {
      table: 'posts',
      before: { rules: [OWNER], grants: [], rowSecurity: false },
      after: { rules: [OWNER], grants: GRANTS, rowSecurity: true },
      findingsAdded: [],
      findingsRemoved: [],
    };
    const prompt = buildConfirmPrompt('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner' }] }, { target: TARGET, access: [access] });
    expect(prompt.message.split('\n')).toEqual([
      '~ posts',
      '    =  rule          select update  The person the row names in owner_id.',
      '    +  grant         select, insert, update and delete to authenticated',
      '    ~  row security  off -> on',
    ]);
  });

  it('lists the columns a change adds, and says when the rows of the table would make it fail', () => {
    const access: PlanTableAccess = {
      ...created('posts', [OWNER]),
      before: { rules: [OWNER], grants: GRANTS, rowSecurity: true },
      columnsAdded: [
        { name: 'entity_id', type: 'uuid', required: true, default: null },
        { name: 'owner_id', type: 'uuid', required: true, default: 'jwt_public.current_user_id()', computed: true },
        { name: 'is_published', type: 'boolean', required: true, default: 'false' },
        { name: 'note', type: 'text', required: false },
      ],
      columnsReused: [{ name: 'title', type: 'text', required: true, default: "'untitled'" }],
      failsIfRows: ['entity_id', 'owner_id'],
    };
    const prompt = buildConfirmPrompt('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner' }] }, { target: TARGET, access: [access] });
    expect(prompt.message.split('\n').slice(-6)).toEqual([
      '    +  column  entity_id     uuid     required',
      '    +  column  owner_id      uuid     required  jwt_public.current_user_id() (new rows only)',
      '    +  column  is_published  boolean  required  false',
      '    +  column  note          text               default not known',
      "    =  column  title         text     required  'untitled'                                    kept as it is",
      '    ! Fails if the table has rows: entity_id and owner_id are required, and those rows get no value. This tool cannot see the rows.',
    ]);
  });

  it('prints the details of a finding under it', () => {
    const access: PlanTableAccess = {
      ...created('posts', [OWNER]),
      before: { rules: [], grants: GRANTS, rowSecurity: true },
      findingsAdded: [
        {
          id: 'reused-column-differs',
          level: 'medium',
          summary: 'A column the rules reuse is not as their node makes it.',
          columns: ['owner_id'],
          details: ['A create must send owner_id itself: the table has no default for it.'],
        },
      ],
    };
    const prompt = buildConfirmPrompt('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner' }] }, { target: TARGET, access: [access] });
    expect(prompt.message.split('\n').slice(-2)).toEqual([
      '    ! finding (medium): A column the rules reuse is not as their node makes it. Column: owner_id.',
      '      A create must send owner_id itself: the table has no default for it.',
    ]);
  });

  it('says what set_access replaces, and that the grants stay', () => {
    const access: PlanTableAccess = { ...created('posts', [OWNER]), before: { rules: [ALL], grants: GRANTS, rowSecurity: true } };
    const prompt = buildConfirmPrompt('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner' }] }, { target: TARGET, access: [access] });
    expect(prompt.title).toBe('Replace the rules of posts');
    expect(prompt.message.split('\n')).toEqual([
      '~ posts',
      '    +  rule   select update  The person the row names in owner_id.',
      '    -  rule   select         Everyone, for every row. (role anonymous)',
      '    =  grant  select, insert, update and delete to authenticated',
    ]);
  });

  it('says a set_access that keeps every rule, grant and column changes nothing', () => {
    const access: PlanTableAccess = { ...created('posts', [OWNER]), before: { rules: [OWNER], grants: GRANTS, rowSecurity: true } };
    const prompt = buildConfirmPrompt('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner' }] }, { target: TARGET, access: [access] });
    expect(prompt.message.split('\n')[0]).toBe('= posts  no change');
  });

  it('ends the message with the notes the precondition resolved, and keeps them as data', () => {
    const notes = ['The backend stores the field name "is_a" as "isa".'];
    const prompt = buildConfirmPrompt('create_field', { table_name: 'posts', field_name: 'is_a', type: 'boolean' }, { target: TARGET, notes });
    expect(prompt.message.split('\n').slice(-1)).toEqual(['Note: The backend stores the field name "is_a" as "isa".']);
    expect(prompt.notes).toEqual(notes);
  });

  it('says a constant default of a number or a boolean as it is, and null as removing it', () => {
    const update = (default_value: unknown) =>
      buildConfirmPrompt('update_field', { table_name: 'posts', field_name: 'count', default_value }, { target: TARGET }).message;
    expect(update(0)).toBe('~ posts.count  default -> 0');
    expect(update(false)).toBe('~ posts.count  default -> false');
    expect(update(null)).toBe('~ posts.count  no default');
    const created = buildConfirmPrompt('create_field', { table_name: 'posts', field_name: 'count', type: 'integer', default_value: 0 }, { target: TARGET });
    expect(created.preview).toMatchObject({ field: { defaultValue: '0' } });
    const blueprint = buildConfirmPrompt(
      'provision_blueprint',
      { name: 'n', definition: { tables: [{ table_name: 'notes', fields: [{ name: 'done', type: 'boolean', default: false }] }] } },
      { target: TARGET },
    );
    expect(blueprint.message).toContain('    done  boolean    false');
  });

  it('falls back to a generic prompt for unknown tools', () => {
    const prompt = buildConfirmPrompt('mystery_tool', {}, { target: TARGET });
    expect(prompt.message).toContain('mystery_tool');
  });

  it('builds a prompt for each entity type change', () => {
    const create = buildConfirmPrompt('create_entity_type', { name: 'org' }, { target: TARGET });
    expect(create.title).toBe('Create entity type org');
    expect(create.message).toContain('+ entity type org');

    const remove = buildConfirmPrompt('delete_entity_type', { entity_type_id: 'etp-1' }, { target: TARGET });
    expect(remove.title).toBe('Delete entity type etp-1');
    expect(remove.message).toMatch(/Its table and rows stay/);
  });

  it('summarizes scope in the create_api_key prompt', async () => {
    const unscoped = buildConfirmPrompt('create_api_key', { key_name: 'deploy bot' }, { target: TARGET });
    expect(unscoped.title).toBe('Create API key deploy bot');
    expect(unscoped.message).toContain('+ API key deploy bot');
    expect(unscoped.message).toContain('unscoped');
    expect(unscoped.message).toMatch(/never to the agent/);

    const scoped = buildConfirmPrompt('create_api_key', {
      key_name: 'ci',
      entity_ids: ['e-1', 'e-2'],
      read_only: true,
    }, { target: TARGET });
    expect(scoped.message).toContain('scoped to 2 entities');
    expect(scoped.message).toContain('read-only');
  });
});

describe('the approval of one call', () => {
  const plan = (message: string) => ({ title: 'Change it', message, target: TARGET });
  const base = { action: 'delete_table', input: { table_name: 'posts' }, cwd: CWD, plan: plan('- posts') };

  it('is one id for the action, its input, the directory and the plan, and another when any of them differs', () => {
    const id = approvalId(base);
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(approvalId({ ...base, input: { table_name: 'posts' } })).toBe(id);
    for (const other of [{ action: 'delete_field' }, { input: { table_name: 'tags' } }, { cwd: '/tmp/other' }, { plan: plan('- tags') }]) {
      expect(approvalId({ ...base, ...other })).not.toBe(id);
    }
  });

  it('leaves out each part of the input the schema marks x-delivery, and nothing else', () => {
    const schema = {
      type: 'object',
      properties: {
        name: { type: 'string' },
        password_stdin: { type: 'boolean', 'x-delivery': true },
        nested: { type: 'object', properties: { from_stdin: { type: 'boolean', 'x-delivery': true }, size: { type: 'number' } } }
      }
    };
    const idOf = (input: Record<string, unknown>) => approvalId({ action: 'login', input, schema, cwd: CWD, plan: plan('+ session') });
    expect(idOf({ name: 'n', password_stdin: true, nested: { from_stdin: true, size: 1 } })).toBe(idOf({ name: 'n', nested: { size: 1 } }));
    expect(idOf({ name: 'm' })).not.toBe(idOf({ name: 'n' }));
    expect(idOf({ name: 'n', nested: { size: 2 } })).not.toBe(idOf({ name: 'n', nested: { size: 1 } }));
  });

  it('leaves out a delivery flag only in the matching nested branch', () => {
    const schema = { properties: { login: { anyOf: [
      { properties: { method: { const: 'password' }, from_stdin: { 'x-delivery': true } } },
      { properties: { method: { const: 'other' }, from_stdin: { type: 'boolean' } } }
    ] } } };
    const idOf = (login: Record<string, unknown>) => approvalId({ ...base, schema, input: { login } });
    expect(idOf({ method: 'password', from_stdin: true })).toBe(idOf({ method: 'password' }));
    expect(idOf({ method: 'other', from_stdin: true })).not.toBe(idOf({ method: 'other' }));
  });
});

describe('requireApproval', () => {
  let shown = 'first';
  const runs: unknown[] = [];
  const gate: GatePolicy = { isGated: () => true, resolvePrompt: async (event) => ({ kind: 'ask', prompt: { title: 'Change it', message: shown, target: TARGET }, input: event.input }) };
  const tool = requireApproval(
    defineHarnessTool({
      name: 'change_it',
      label: 'Change it',
      description: 'Change it.',
      parameters: z.object({ name: z.string() }),
      effect: 'write',
      async execute(params) {
        runs.push(params);
        return { content: [{ type: 'text', text: 'changed' }], details: { changed: true } };
      }
    })
  );
  const approve = async (toolCallId: string, input: Record<string, unknown>) => {
    const decision = await gate.resolvePrompt({ toolName: 'change_it', toolCallId, input }, CWD);
    if (decision.kind !== 'ask') throw new Error('the test gate always asks');
    recordApproval(toolCallId, CWD, { id: approvalId({ action: 'change_it', input, cwd: CWD, plan: decision.prompt }), gate });
  };
  beforeEach(() => {
    shown = 'first';
    runs.length = 0;
  });

  it('runs a call while its plan is still the one the person approved', async () => {
    await approve('call-1', { name: 'a' });
    const result = await tool.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'call-1' });
    expect(result.failure).toBeUndefined();
    expect(runs).toEqual([{ name: 'a' }]);
  });

  it('refuses a call whose plan changed after the approval, or whose input is not the approved one, and changes nothing', async () => {
    await approve('call-2', { name: 'a' });
    shown = 'second';
    expect((await tool.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'call-2' })).failure?.code).toBe('plan-changed');
    await approve('call-3', { name: 'a' });
    expect((await tool.execute({ name: 'b' }, { cwd: CWD, toolCallId: 'call-3' })).failure?.code).toBe('plan-changed');
    expect(runs).toEqual([]);
  });

  it('refuses a call id that no one approved, and an approval that was used already', async () => {
    expect((await tool.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'never' })).failure?.code).toBe('not-approved');
    await approve('call-4', { name: 'a' });
    await tool.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'call-4' });
    expect((await tool.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'call-4' })).failure?.code).toBe('not-approved');
    expect(runs).toEqual([{ name: 'a' }]);
  });

  it('runs a call that carries no call id as it is, since no gated host made it', async () => {
    await tool.execute({ name: 'a' }, { cwd: CWD });
    expect(runs).toEqual([{ name: 'a' }]);
  });

  it('refuses an expired approval before its cleanup callback runs', async () => {
    jest.useFakeTimers({ now: 0 });
    try {
      await approve('expired', { name: 'a' });
      jest.setSystemTime(60_000);
      expect((await tool.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'expired' })).failure?.code).toBe('not-approved');
      expect(runs).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('gives the tool the approved target, with only the rows of the tables the person kept', async () => {
    const rows = [{ tableName: 'companies', keys: ['k1'] }, { tableName: 'contacts', keys: ['c1', 'c2'] }];
    const rowsGate: GatePolicy = { isGated: () => true, resolvePrompt: async (event) => ({ kind: 'ask', prompt: { title: 'Delete', message: '', target: { ...TARGET, rows } }, input: event.input }) };
    const approved: unknown[] = [];
    const deleteIt = requireApproval(
      defineHarnessTool({
        name: 'delete_it',
        label: 'Delete it',
        description: 'Delete it.',
        parameters: z.object({ name: z.string() }),
        effect: 'write',
        async execute(_params, ctx) {
          approved.push(ctx.approved);
          return { content: [{ type: 'text', text: 'deleted' }], details: {} };
        }
      })
    );
    const decision = await rowsGate.resolvePrompt({ toolName: 'delete_it', toolCallId: 'call-5', input: { name: 'a' } }, CWD);
    if (decision.kind !== 'ask') throw new Error('the test gate always asks');
    const id = approvalId({ action: 'delete_it', input: { name: 'a' }, cwd: CWD, plan: decision.prompt });
    recordApproval('call-5', CWD, { id, gate: rowsGate, tables: ['contacts', 'deals'] });
    recordApproval('call-6', CWD, { id, gate: rowsGate });

    await deleteIt.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'call-5' });
    await deleteIt.execute({ name: 'a' }, { cwd: CWD, toolCallId: 'call-6' });

    expect(approved).toEqual([{ ...TARGET, rows: [rows[1]] }, { ...TARGET, rows }]);
  });
});

describe('a plan shows every input that changes what the call does', () => {
  const message = (tool: string, input: Record<string, unknown>) => buildConfirmPrompt(tool, input, { target: TARGET }).message;

  it('add_relation: the delete action and whether the link is required', () => {
    const link = { source_table: 'tasks', target_table: 'projects', field_name: 'project_id' };
    expect(message('add_relation', { ...link, delete_action: 'r', is_required: true })).toBe('+ tasks.project_id  -> projects  on delete restrict  required');
    expect(message('add_relation', { ...link, delete_action: 'c' })).toBe('+ tasks.project_id  -> projects  on delete cascade');
    expect(message('add_relation', link)).toBe('+ tasks.project_id  -> projects  on delete no action');
  });

  it('add_relation and provision_blueprint: the rules, grants and findings of the junction table a many-to-many relation makes', () => {
    const junction: PlanTableAccess = {
      table: 'post_tags',
      after: { rules: [], grants: ['select, insert, update and delete to authenticated'], rowSecurity: true },
      findingsAdded: [{ id: 'granted-without-policy', level: 'low', summary: 'No rule lets anyone do it.' }],
      findingsRemoved: []
    };
    const relation = { $type: 'RelationManyToMany', source_table: 'posts', target_table: 'tags', junction_table_name: 'post_tags' };
    const shown = (tool: string, input: Record<string, unknown>) => buildConfirmPrompt(tool, input, { target: TARGET, access: [junction] }).message.split('\n');

    for (const lines of [shown('add_relation', { ...relation, relation_type: 'many_to_many' }), shown('provision_blueprint', { definition: { tables: [], relations: [relation] } })]) {
      expect(lines).toContainEqual(expect.stringMatching(/^ +rule +none$/));
      expect(lines).toContainEqual(expect.stringMatching(/^ +grant +select, insert, update and delete to authenticated$/));
      expect(lines).toContainEqual(expect.stringMatching(/^ +! .*No rule lets anyone do it\./));
    }
  });

  it('create_entity_type: each option it is created with', () => {
    expect(message('create_entity_type', { name: 'team', prefix: 'team', parent_entity: 'org', is_visible: true, has_invites: true, has_storage: true })).toBe(
      '+ entity type team  a table for its rows, and tables for who belongs to each one\n    prefix team, under org, visible, with invites, storage'
    );
  });

  it('apply_template and create_template: the name and the catalog text they give', () => {
    expect(message('apply_template', { templateName: 'Blog', nameOverride: 'blog_two' })).toContain('+ blueprint blog_two  from template Blog');
    const saved = message('create_template', { displayName: 'Blog', description: 'A blog', categories: ['content', 'cms'] });
    expect(saved).toContain('description: A blog');
    expect(saved).toContain('categories: content, cms');
  });

  it('provision_blueprint: the min, max and regexp of a field after its type and default', () => {
    const shown = message('provision_blueprint', {
      definition: { tables: [{ table_name: 'recipes', fields: [{ name: 'servings', type: 'integer', default: 4, min: 1, max: 50 }, { name: 'code', type: 'text', regexp: '^[A-Z]{3}$' }, { name: 'stars', type: 'integer', min: 0 }] }] }
    });

    expect(shown).toMatch(/\n +servings +integer +4 +min 1, max 50\n/);
    expect(shown).toMatch(/\n +code +text +regexp \^\[A-Z\]\{3\}\$\n/);
    expect(shown).toMatch(/\n +stars +integer +min 0(\n|$)/);
  });

  it('provision_blueprint: the nodes of each table, and the column, kind and delete action of each relation', () => {
    const shown = message('provision_blueprint', {
      definition: {
        tables: [{ table_name: 'tasks', nodes: ['DataId', { $type: 'DataSoftDelete', data: {} }], fields: [{ name: 'title', type: 'text' }] }, { table_name: 'projects' }],
        relations: [{ $type: 'RelationBelongsTo', source_table: 'tasks', target_table: 'projects', field_name: 'project_id', delete_action: 'c' }],
        indexes: [{ table_name: 'tasks', columns: ['title'] }]
      }
    });
    expect(shown).toContain('nodes  DataId, DataSoftDelete');
    expect(shown).toContain('+ link  tasks.project_id -> projects  (RelationBelongsTo, on delete cascade)');
    expect(shown).toContain('+ 1 index');
  });
});

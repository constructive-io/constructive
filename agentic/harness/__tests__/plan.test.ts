import { createConstructiveGatePolicy } from '../src/gating/constructive-policy';
import { type ConfirmPreview, type ConfirmPreviewTable, type PlanTarget, renderPlan } from '../src/gating/preview';
import { buildConfirmPrompt } from '../src/gating/prompts';

const API = 'http://api.localhost:3000/graphql';
const TARGET = { kind: 'account', apiEndpoint: API, account: { userId: 'user-1' } } as const;

const products: ConfirmPreviewTable = {
  name: 'products',
  fields: [
    { name: 'title', type: 'text', isRequired: true, defaultValue: null },
    { name: 'price', type: 'numeric', isRequired: false, defaultValue: '0' }
  ],
  policies: ['AuthzDirectOwner'],
  relationCount: 1
};

describe('renderPlan', () => {
  it('prints the title, then the change list of the message, then one line of what the change acts on', () => {
    const text = renderPlan({
      title: 'Delete table posts',
      message: '- posts  the table and all its rows\n! This cannot be undone.',
      target: {
        kind: 'database',
        database: { name: 'shop', id: '01a218ba-2e73-787a-b312-51a7231a27dd' },
        apiEndpoint: API,
        account: { userId: 'user-1', email: 'ada@example.com' },
      },
    });
    expect(text).toBe([
      'Delete table posts',
      '  - posts  the table and all its rows',
      '  ! This cannot be undone.',
      '',
      `  Database shop (01a218ba) at ${API}, as ada@example.com`,
    ].join('\n'));
  });

  it('shows a database id that is not a UUID whole', () => {
    const text = renderPlan({ title: 'Delete table posts', message: '- posts', target: { kind: 'database', database: { name: '', id: 'db-1' }, apiEndpoint: API, account: { userId: 'user-1' } } });
    expect(text.split('\n')[3]).toBe(`  Database db-1 at ${API}, as user user-1`);
  });

  it('names the agent a change is made as, for the person whose account it is', () => {
    const agent = { name: 'shop', principalId: 'p-1' };
    const target = (account: { userId: string; email?: string }): PlanTarget => ({ kind: 'account', apiEndpoint: API, account: { ...account, agent } });
    expect(renderPlan({ title: 'T', message: 'm', target: target({ userId: 'user-1', email: 'owner@example.com' }) }).split('\n')[3]).toBe(`  At ${API}, as agent shop, for owner@example.com`);
    expect(renderPlan({ title: 'T', message: 'm', target: target({ userId: 'user-1' }) }).split('\n')[3]).toBe(`  At ${API}, as agent shop, for user user-1`);
  });

  it('names the app user a change of rows is made as by its email', () => {
    const target: PlanTarget = { kind: 'database', database: { name: 'shop', id: 'db-1' }, apiEndpoint: API, account: { userId: 'user-1' }, appUserId: 'u-9', appUserEmail: 'sam@app.test' };
    expect(renderPlan({ title: 'T', message: 'm', target }).split('\n')[3]).toBe(`  Database shop (db-1) at ${API}, as user user-1, app user sam@app.test`);
  });

  it('names the backend, the account and the replaced database of a new database', () => {
    const text = renderPlan({ title: 'Replace the database of this directory', message: 'm', target: { ...TARGET, replaces: { name: 'old', id: 'db-0' } } });
    expect(text.split('\n')[3]).toBe(`  At ${API}, as user user-1, replacing old (db-0)`);
  });

  it('says when a request goes out with no credential', () => {
    const text = renderPlan({ title: 'Send signUp', message: 'm', target: { kind: 'no-credential', endpoint: 'http://auth.localhost:3000/graphql' } });
    expect(text.split('\n')[3]).toBe('  At http://auth.localhost:3000/graphql, with no credential');
  });
});

describe('the rows of add_records', () => {
  it('lists the first five rows under their keys, and counts the rest', () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ title: `Post ${index + 1}`, tags: ['a'], draft: null as unknown }));
    const { title, message } = buildConfirmPrompt('add_records', { table_name: 'posts', records: rows }, { target: TARGET });
    expect(title).toBe('Add 12 rows to posts');
    expect(message).toMatch(/^\+ 12 rows into posts\n {4}title\s+tags\s+draft\n {4}Post 1\s+\["a"\]\s+null\n/);
    expect(message).toMatch(/Post 5\b/);
    expect(message).not.toMatch(/Post 6/);
    expect(message).toMatch(/… and 7 more rows$/);
  });
});

describe('the rows of update_records', () => {
  it('names the rows it changes, and shows them as records', () => {
    const records = [{ id: '@deals[0]', data_room_id: 'r1' }];
    const prompt = buildConfirmPrompt('update_records', { table_name: 'deals', records }, { target: TARGET });
    expect(prompt.title).toBe('Change 1 row in deals');
    expect(prompt.message).toMatch(/^~ 1 row in deals\n {4}id\s+data_room_id\n {4}@deals\[0\]\s+r1/);
    expect(prompt.preview).toEqual({ kind: 'records', tableName: 'deals', rows: records });
  });
});

describe('the rows of delete_records', () => {
  const table = (tableName: string, keys: string[]) => ({ tableName, keyName: 'id', keys, count: keys.length, rows: keys.map((id) => ({ id })) });

  it('counts the rows of each table in the order it resolved, then each effect, from the preview the precondition built', async () => {
    const preview = {
      kind: 'delete-records' as const,
      tables: [table('contacts', ['c1', 'c2']), table('companies', ['k1'])],
      effects: ['Deleting companies also deletes the notes rows that point at them.'],
      links: [{ parent: 'companies', child: 'contacts', effect: 'restrict' as const }],
    };
    const policy = createConstructiveGatePolicy({
      effectOf: () => 'write',
      precondition: async (_toolName, input) => ({ kind: 'ready', target: TARGET, preview, notes: ['deals has no sample rows left.'], input }),
      resolveTemplatePreview: async () => undefined,
    });
    const input = { tables: [{ table_name: 'companies', all: true }, { table_name: 'contacts', all: true }, { table_name: 'deals', sample: true }] };
    const decision = await policy.resolvePrompt({ toolName: 'delete_records', toolCallId: 'tc-1', input }, '/tmp/project');
    expect(decision).toEqual({
      kind: 'ask',
      prompt: expect.objectContaining({
        title: 'Delete 3 rows from 2 tables',
        message: [
          '- 2 rows from contacts',
          '    id',
          '    c1',
          '    c2',
          '- 1 row from companies',
          '    id',
          '    k1',
          '! Deleting companies also deletes the notes rows that point at them.',
          '! This cannot be undone.',
          'Note: deals has no sample rows left.',
        ].join('\n'),
        preview,
      }),
      input,
    });
  });

  it('lists the rows the preview shows, and counts the rest', () => {
    const preview: ConfirmPreview = { kind: 'delete-records', tables: [{ ...table('deals', ['d1', 'd2']), count: 9 }], effects: [], links: [] };
    expect(buildConfirmPrompt('delete_records', {}, { target: TARGET, preview }).message.split('\n').slice(0, 5)).toEqual([
      '- 9 rows from deals',
      '    id',
      '    d1',
      '    d2',
      '    … and 7 more rows',
    ]);
  });

  it('names the one table in the title', () => {
    const preview: ConfirmPreview = { kind: 'delete-records', tables: [table('deals', ['d1', 'd2'])], effects: [], links: [] };
    expect(buildConfirmPrompt('delete_records', {}, { target: TARGET, preview }).title).toBe('Delete 2 rows from deals');
  });
});

describe('the tables of create_template', () => {
  it('lists the tables the template takes under the change, one line each', async () => {
    const policy = createConstructiveGatePolicy({
      effectOf: () => 'write',
      precondition: async (_toolName, input) => ({ kind: 'ready', target: TARGET, input }),
      resolveTemplatePreview: async () => ({ kind: 'template', displayName: 'Shop', blueprintName: 'shop-v1', tables: [products, { ...products, name: '', fields: [], policies: [] }] }),
    });
    const decision = await policy.resolvePrompt({ toolName: 'create_template', toolCallId: 'tc-1', input: { displayName: 'Shop', blueprintName: 'shop-v1' } }, '/tmp');
    expect(decision.kind === 'ask' && decision.prompt.message.split('\n')).toEqual([
      '+ template Shop  from blueprint shop-v1; private until made public',
      '    products   2 fields  rules: AuthzDirectOwner',
      '    (no name)  0 fields',
    ]);
  });
});

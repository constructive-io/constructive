import type { HarnessToolContext } from '@agentic-kit/harness';

jest.mock('../src/context', () => ({ resolveProjectContext: jest.fn() }));

import { modules } from '@constructive-io/sdk';

import { buildBlueprint, waitForConstruction } from '../src/blueprint-construction';
import { resolveProjectContext } from '../src/context';
import { provisionBlueprintTool } from '../src/tools/provision-blueprint';

const mockResolve = resolveProjectContext as jest.MockedFunction<typeof resolveProjectContext>;

type Row = { status: string; tableMap?: Record<string, string> };

// A schema from before the queued build has no `error` column, and rejects any
// query that names it.
const NO_ERROR_COLUMN = Symbol('no error column');
// A status read the backend refuses.
const REFUSED = Symbol('refused');
// A construct request that never gets an answer.
const DROPPED = Symbol('dropped');

type Backend = {
  statuses: ReadonlyArray<Row | typeof REFUSED>;
  error?: unknown;
  construct?: typeof DROPPED;
  onRead?: () => void;
};

const ok = (data: unknown): modules.QueryResult<unknown> => ({ ok: true, data, errors: undefined });

// The modules backend behind the real ORM client, so the test sees the
// documents the SDK builds. Each status read returns the next of `statuses`,
// and the last one repeats.
function backend({ statuses, error = null, construct, onRead }: Backend) {
  const documents: string[] = [];
  let reads = 0;
  const answer = (document: string): modules.QueryResult<unknown> => {
    documents.push(document);
    if (document.includes('constructBlueprint')) {
      if (construct === DROPPED) throw new TypeError('fetch failed');
      return ok({ constructBlueprint: { result: 'con-1' } });
    }
    if (document.includes('createBlueprint')) {
      return ok({ createBlueprint: { blueprint: { id: 'bp-1', name: 'library' } } });
    }
    if (/\berror\b/.test(document)) {
      if (error === NO_ERROR_COLUMN) {
        const message = 'Cannot query field "error" on type "BlueprintConstruction".';
        return { ok: false, data: null, errors: [{ message }] };
      }
      return ok({ blueprintConstructions: { nodes: [{ error }] } });
    }
    onRead?.();
    const row = statuses[Math.min(reads++, statuses.length - 1)];
    if (row === REFUSED) {
      return { ok: false, data: null, errors: [{ message: 'permission denied for table blueprint_construction' }] };
    }
    return ok({ blueprintConstructions: { nodes: [row] } });
  };
  const adapter: modules.GraphQLAdapter = {
    execute: async <T>(document: string) => answer(document) as modules.QueryResult<T>,
  };
  return { client: modules.createClient({ adapter }), documents, reads: () => reads };
}

// A clock that only moves when the wait sleeps.
function fakeTime() {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number): Promise<void> => {
      t += ms;
    },
  };
}

const INPUT = { blueprintId: 'bp-1', schemaId: 'schema-1' };

describe('waiting for a blueprint build', () => {
  it('polls a queued build until it is constructed and returns its tables', async () => {
    const { client, documents } = backend({
      statuses: [
        { status: 'pending' },
        { status: 'constructing' },
        { status: 'constructed', tableMap: { books: 'tbl-1', authors: 'tbl-2' } },
      ],
    });

    await expect(buildBlueprint(client, INPUT, fakeTime())).resolves.toEqual({
      constructionId: 'con-1',
      tables: { books: 'tbl-1', authors: 'tbl-2' },
    });
    // The status reads never name `error`, so they stay valid on older schemas.
    expect(documents.filter((doc) => /\berror\b/.test(doc))).toEqual([]);
  });

  it.each([
    [
      'a public coded error, by its code and context',
      { code: 'BLUEPRINT_MODULE_NOT_INSTALLED', context: { module: 'agent' }, class: 'public' },
      'The blueprint build failed with the code BLUEPRINT_MODULE_NOT_INSTALLED {"module":"agent"}. Construction id: con-1.',
    ],
    [
      'an internal coded error, by its code and context',
      { code: 'SOME_INTERNAL_CODE', context: { table: 'field' }, class: 'internal' },
      'The blueprint build failed with the code SOME_INTERNAL_CODE {"table":"field"}. Construction id: con-1.',
    ],
    // What a live backend stored for a check that names a column the table does not have.
    [
      'a coded error with a reason, by its reason with the values filled in',
      { code: 'PROVISION_CHECK_CONSTRAINT', class: 'internal', context: { arg1: 'quantity', arg2: 'stock', reason: 'field "%" not found on table "%"' } },
      'The blueprint build failed with the code PROVISION_CHECK_CONSTRAINT: field "quantity" not found on table "stock". Construction id: con-1.',
    ],
    // What the backend's field check stores for a default its column type cannot read: a detail, and the field.
    [
      'a coded error with a detail, by its detail and the field it names',
      {
        code: 'BAD_FIELD_INPUT_INVALID_DEFAULT',
        class: 'public',
        context: {
          detail: 'The default value must be a valid uuid, given as the plain value without quotes or a SQL type cast such as ::uuid.',
          problem: 'sql_cast_suffix',
          expected: 'uuid',
          field: 'customer_id',
        },
      },
      'The blueprint build failed with the code BAD_FIELD_INPUT_INVALID_DEFAULT on field "customer_id": The default value must be a valid uuid, given as the plain value without quotes or a SQL type cast such as ::uuid. Construction id: con-1.',
    ],
    [
      'a database error, by its text and code',
      { code: '57014', message: 'canceling statement due to statement timeout' },
      'The blueprint build failed: the database answered "canceling statement due to statement timeout" (code 57014). Construction id: con-1.',
    ],
    ['no error, by the construction id', null, 'The blueprint build failed, and the backend gave no reason. Construction id: con-1.'],
  ])('says %s of a failed build', async (_kind, error, message) => {
    const { client } = backend({ statuses: [{ status: 'pending' }, { status: 'failed' }], error });

    await expect(buildBlueprint(client, INPUT, fakeTime())).rejects.toThrow(new Error(message));
  });

  it('fails clearly when the schema has no error column, without the text of the refusal', async () => {
    const { client } = backend({ statuses: [{ status: 'failed' }], error: NO_ERROR_COLUMN });

    await expect(buildBlueprint(client, INPUT, fakeTime())).rejects.toThrow(
      new Error('The blueprint build failed, and its reason could not be read (the backend answered with an error without a public code). Construction id: con-1.'),
    );
  });

  it('gives up at the deadline and says the build may still finish', async () => {
    const { client } = backend({ statuses: [{ status: 'pending' }] });

    await expect(waitForConstruction(client, 'con-1', fakeTime())).rejects.toThrow(
      /still waiting in the backend's build queue after 240 s\. The build may still finish/,
    );
  });

  it('stops polling as soon as the signal aborts', async () => {
    const controller = new AbortController();
    const { client, reads } = backend({
      statuses: [{ status: 'pending' }],
      onRead: () => controller.abort(),
    });

    // A short deadline, so a wait that ignored the signal fails fast instead
    // of polling for minutes.
    const options = { signal: controller.signal, pollMs: 1_000, deadlineMs: 1_000 };
    await expect(waitForConstruction(client, 'con-1', options)).rejects.toThrow(
      /^Stopped waiting for the blueprint build/,
    );
    expect(reads()).toBe(1);
  });
});

describe('provision_blueprint', () => {
  async function provision(
    client: ReturnType<typeof backend>['client'],
    fields: { name: string; type: string; default: string }[] = [],
  ) {
    // The project has no table yet, so the blueprint's tables are free to make.
    const noTables = { table: { findMany: () => ({ execute: async () => ({ ok: true, data: { tables: { nodes: [] as { name: string }[] } } }) }) } };
    mockResolve.mockResolvedValue({
      context: { api: noTables, modules: client, databaseId: 'db-1', schemaId: 'schema-1', ownerId: 'user-1' },
      reason: '',
    } as never);
    const ctx: HarnessToolContext = { cwd: '/tmp/project' };
    const result = await provisionBlueprintTool.execute(
      {
        name: 'library',
        definition: { tables: [{ table_name: 'books', fields, policies: [] }] },
      } as never,
      ctx,
    );
    return result;
  }

  it('names what attaching realtime to a table of a module made, instead of counting no table', async () => {
    const { client } = backend({ statuses: [{ status: 'constructed', tableMap: {} }] });
    const noTables = { table: { findMany: () => ({ execute: async () => ({ ok: true, data: { tables: { nodes: [] as { name: string }[] } } }) }) } };
    mockResolve.mockResolvedValue({
      context: { api: noTables, modules: client, databaseId: 'db-1', schemaId: 'schema-1', ownerId: 'user-1' },
      reason: '',
    } as never);
    const module = { type: 'notifications', scope: 'app', table: 'notifications' };

    const result = await provisionBlueprintTool.execute(
      { name: 'live', definition: { tables: [{ module, nodes: [{ $type: 'DataRealtime' }] }] } } as never,
      { cwd: '/tmp/project' },
    );

    expect(result.failure).toBeUndefined();
    expect(result.details).toMatchObject({
      created: 0,
      tables: [],
      attached: [{ table: 'notifications of the notifications module (scope app)', module, nodes: ['DataRealtime'], fields: [], policies: [] }],
      realtime: [{ table: 'notifications of the notifications module (scope app)', subscriberTable: null, operations: ['INSERT', 'UPDATE', 'DELETE'] }],
    });
    expect(result.content).toEqual([{
      type: 'text',
      text: [
        'Changed 1 module table from "live":',
        '  - notifications of the notifications module (scope app) (nodes: DataRealtime)',
        '  - realtime for notifications of the notifications module (scope app): the realtime module, unless the database has it, a subscriber table, 3 triggers (INSERT, UPDATE, DELETE)',
      ].join('\n'),
    }]);
  });

  it('names each table the provisions of a module entry change, and realtime under the name the backend stored', async () => {
    const { client } = backend({ statuses: [{ status: 'constructed', tableMap: {} }] });
    const noTables = { table: { findMany: () => ({ execute: async () => ({ ok: true, data: { tables: { nodes: [] as { name: string }[] } } }) }) } };
    mockResolve.mockResolvedValue({
      context: { api: noTables, modules: client, databaseId: 'db-1', schemaId: 'schema-1', ownerId: 'user-1' },
      reason: '',
    } as never);
    const rule = { $type: 'AuthzAllowAll' };
    const relation = { $type: 'RelationManyToMany', source_table: 'LiveFeed', target_table: 'LiveFeed', junction_table_name: 'feed_links', nodes: ['DataRealtime'] };

    const result = await provisionBlueprintTool.execute(
      {
        name: 'live',
        definition: {
          tables: [
            { module: { type: 'image', scope: 'app' }, provisions: { registries: { policies: [rule] }, versions: { nodes: ['DataRealtime'], fields: [{ name: 'topic', type: { name: 'text' } }] } } },
            { table_name: 'LiveFeed', nodes: ['DataRealtime'], policies: [] },
          ],
          relations: [relation],
        },
      } as never,
      { cwd: '/tmp/project' },
    );

    expect(result.failure).toBeUndefined();
    expect(result.details.attached).toEqual([
      { table: 'registries of the image module (scope app)', module: { type: 'image', scope: 'app', table: 'registries' }, nodes: [], fields: [], policies: ['AuthzAllowAll'] },
      { table: 'versions of the image module (scope app)', module: { type: 'image', scope: 'app', table: 'versions' }, nodes: ['DataRealtime'], fields: ['topic'], policies: [] },
    ]);
    expect(result.details.realtime.map((realtime) => [realtime.table, realtime.subscriberTable])).toEqual([
      ['versions of the image module (scope app)', null],
      [result.details.tables[0].name, `${result.details.tables[0].name}_subscriber`],
      ['feed_links', 'feed_links_subscriber'],
    ]);
    expect(result.details.tables[0].name).not.toBe('LiveFeed');
  });

  it.each([
    ['text', "CASE WHEN true THEN 'pending' ELSE 'approved' END", 'a CASE expression'],
    ['date', 'today', '"today" is read once'],
  ])('rejects an unsupported %s default before creating the blueprint', async (type, value, message) => {
    const { client, documents } = backend({ statuses: [{ status: 'succeeded', tableMap: {} }] });

    const result = await provision(client, [{ name: 'status', type, default: value }]);

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringMatching(/definition\.tables\.0\.fields\.0\.default/),
    });
    expect(result.failure?.message).toContain(message);
    expect(documents).toEqual([]);
  });

  it('reports a failed build instead of the tables it asked for', async () => {
    const { client } = backend({
      statuses: [{ status: 'failed' }],
      error: { code: 'RELATION_TARGET_NOT_FOUND', context: { target_table: 'authors' }, class: 'public' },
    });

    expect((await provision(client)).details).toMatchObject({
      created: 0,
      error: 'Failed to provision "library": The blueprint build failed with the code RELATION_TARGET_NOT_FOUND {"target_table":"authors"}. Construction id: con-1.',
    });
  });

  it("says the backend's own reason of a failed build, and that the build made nothing", async () => {
    const { client } = backend({
      statuses: [{ status: 'failed' }],
      error: { code: '23502', message: 'null value in column "name" of relation "field" violates not-null constraint' },
    });

    const result = await provision(client);

    expect(result.failure).toMatchObject({
      code: 'failed',
      message:
        'Failed to provision "library": The blueprint build failed: the database answered "null value in column "name" of relation "field" violates not-null constraint" (code 23502). ' +
        'Construction id: con-1.',
      hint: 'The backend undid the whole build, so it made nothing: fix the part of the input that the message names, then send it again.',
    });
  });

  it('gives the code and context of a build that failed for a module the database lacks, and says to provision it', async () => {
    const { client } = backend({
      statuses: [{ status: 'failed' }],
      error: { code: 'DATA_I18N_MODULE_NOT_PROVISIONED', context: { database_id: 'db-1' }, class: 'public' },
    });

    const result = await provision(client);

    expect(result.failure).toMatchObject({
      code: 'failed',
      hint: 'The backend undid the whole build, so it made nothing. The database lacks a module that the input needs: provision the module, then send the input again.',
      context: { code: 'DATA_I18N_MODULE_NOT_PROVISIONED', database_id: 'db-1' },
    });
  });

  // A queued build carries on without the call, so the host must not call
  // again; a construct that never answered queued nothing.
  it.each([
    ['its status could not be read after the build was queued', { statuses: [REFUSED] }, 'con-1'],
    ['the construct request never answered', { statuses: [], construct: DROPPED }, null],
  ] as const)('carries the construction id only once a build is queued: %s', async (_case, setup, id) => {
    const { client } = backend(setup);

    const { details } = await provision(client);
    expect(details.error).toBeTruthy();
    expect(details.error).not.toContain('permission denied for table');
    expect(details.constructionId).toBe(id);
  });
});

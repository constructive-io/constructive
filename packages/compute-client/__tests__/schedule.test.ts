import assert from 'node:assert/strict';

import { type GqlExecutor, ScheduleGql } from '../src';

type Call = { document: string; variables: Record<string, unknown> };

function stub(responses: unknown[]): { executor: GqlExecutor; calls: Call[] } {
  const calls: Call[] = [];
  let index = 0;
  const executor: GqlExecutor = {
    async execute<T>(document: string, variables?: Record<string, unknown>) {
      calls.push({ document, variables: variables ?? {} });
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return { ok: true as const, data: next as T, errors: undefined };
    },
  };
  return { executor, calls };
}

function client(executor: GqlExecutor): ScheduleGql {
  return new ScheduleGql({ endpoint: 'http://compute.localhost/graphql', bearer: 'k', executor });
}

function scheduleNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'sched_1',
    name: 'daily digest',
    scheduleInfo: { rule: '0 9 * * *' },
    payload: { prompt: 'summarize the day', scheduleId: 'sched_1' },
    isActive: true,
    suspendedReason: null,
    createdAt: '2026-09-21T00:00:00Z',
    updatedAt: null,
    ...overrides,
  };
}

test('findTarget looks up the per-database definition by task identifier', async () => {
  const { executor, calls } = stub([
    { functionDefinitions: { nodes: [{ id: 'def_1', graphId: 'graph_1' }] } },
  ]);
  const target = await client(executor).findTarget('db_1');

  assert.deepEqual(target, { definitionId: 'def_1', graphId: 'graph_1' });
  assert.deepEqual(calls[0].variables?.where, {
    databaseId: { equalTo: 'db_1' },
    taskIdentifier: { equalTo: 'agent:scheduled_code_task' },
  });
});

test('findTarget returns null when the database has no target yet', async () => {
  const { executor, calls } = stub([{ functionDefinitions: { nodes: [] } }]);
  assert.equal(await client(executor).findTarget('db_1'), null);
  assert.equal(calls.length, 1);
});

test('ensureTarget reuses an existing target without writing', async () => {
  const { executor, calls } = stub([
    { functionDefinitions: { nodes: [{ id: 'def_1', graphId: 'graph_1' }] } },
  ]);
  const target = await client(executor).ensureTarget('db_1');

  assert.deepEqual(target, { definitionId: 'def_1', graphId: 'graph_1' });
  assert.equal(calls.length, 1);
});

test('ensureTarget imports the wrapper graph and publishes it on the cron channel', async () => {
  const { executor, calls } = stub([
    { functionDefinitions: { nodes: [] } },
    { databaseImportGraphJson: { result: 'graph_1' } },
    { createFunctionDefinition: { functionDefinition: { id: 'def_1', graphId: 'graph_1' } } },
  ]);
  const target = await client(executor).ensureTarget('db_1');

  assert.deepEqual(target, { definitionId: 'def_1', graphId: 'graph_1' });
  assert.match(calls[1].document, /databaseImportGraphJson\(input: \$input\)/);
  const imported = calls[1].variables?.input as {
    databaseId: string;
    graphJson: {
      nodes: { name: string; type: string }[];
      edges: { src: { node: string; port: string }; dst: { node: string; port: string } }[];
    };
  };
  assert.equal(imported.databaseId, 'db_1');
  // The backend refuses a node type that is not `category:name`.
  assert.deepEqual(
    imported.graphJson.nodes.map((n) => [n.name, n.type]),
    [
      ['in_prompt', 'core:graphInput'],
      ['code_task', 'agent:code_task'],
      ['out_summary', 'core:graphOutput'],
      ['out_thread_id', 'core:graphOutput'],
      ['out_run_id', 'core:graphOutput'],
    ],
  );
  const exported = imported.graphJson.edges
    .filter((e) => e.src.node === 'code_task')
    .map((e) => e.src.port);
  assert.deepEqual(exported, ['summary', 'thread_id', 'run_id']);

  assert.match(calls[2].document, /createFunctionDefinition/);
  const definition = (calls[2].variables.input as { functionDefinition: Record<string, unknown> })
    .functionDefinition;
  assert.equal(definition.databaseId, 'db_1');
  assert.equal(definition.category, 'agent');
  assert.equal(definition.name, 'scheduled_code_task');
  assert.equal(definition.runtime, 'graph');
  assert.equal(definition.graphId, 'graph_1');
  assert.equal(definition.isPublished, true);
  assert.deepEqual(definition.accessChannels, ['cron']);
});

test('ensureTarget adopts a concurrent winner when the definition insert fails', async () => {
  const calls: string[] = [];
  const responses: Record<string, unknown>[] = [
    { functionDefinitions: { nodes: [] } },
    { databaseImportGraphJson: { result: 'graph_2' } },
    { functionDefinitions: { nodes: [{ id: 'def_1', graphId: 'graph_1' }] } },
  ];
  const executor: GqlExecutor = {
    async execute<T>(document: string) {
      calls.push(document);
      if (document.includes('createFunctionDefinition')) {
        return { ok: false as const, data: null, errors: [{ message: 'duplicate key value' }] };
      }
      return { ok: true as const, data: responses.shift() as T, errors: undefined };
    },
  };
  const target = await client(executor).ensureTarget('db_1');

  assert.deepEqual(target, { definitionId: 'def_1', graphId: 'graph_1' });
  assert.equal(calls.length, 4);
});

test('list filters by database and definition and flattens the JSON columns', async () => {
  const { executor, calls } = stub([{ functionSchedules: { nodes: [scheduleNode()] } }]);
  const schedules = await client(executor).list('db_1', 'def_1');

  assert.equal(schedules.length, 1);
  assert.equal(schedules[0].rule, '0 9 * * *');
  assert.equal(schedules[0].prompt, 'summarize the day');
  assert.equal(schedules[0].suspendedReason, null);
  assert.deepEqual(calls[0].variables?.where, {
    databaseId: { equalTo: 'db_1' },
    functionDefinitionId: { equalTo: 'def_1' },
  });
  assert.deepEqual(calls[0].variables?.orderBy, ['CREATED_AT_DESC']);
});

test('list tolerates JSON columns delivered as strings', async () => {
  const { executor } = stub([
    {
      functionSchedules: {
        nodes: [
          scheduleNode({
            scheduleInfo: '{"rule":"*/5 * * * *"}',
            payload: '{"prompt":"ping"}',
          }),
        ],
      },
    },
  ]);
  const [schedule] = await client(executor).list('db_1', 'def_1');

  assert.equal(schedule.rule, '*/5 * * * *');
  assert.equal(schedule.prompt, 'ping');
});

test('create sends one client uuid as both the row id and payload.scheduleId', async () => {
  const { executor, calls } = stub([
    { createFunctionSchedule: { functionSchedule: scheduleNode() } },
  ]);
  await client(executor).create({
    databaseId: 'db_1',
    definitionId: 'def_1',
    projectId: 'proj_1',
    name: 'daily digest',
    rule: '0 9 * * *',
    prompt: 'summarize the day',
  });

  assert.match(calls[0].document, /createFunctionSchedule\(/);
  const input = (
    calls[0].variables.input as {
      functionSchedule: {
        id: string;
        functionDefinitionId: string;
        databaseId: string;
        scheduleInfo: { rule: string };
        payload: { prompt: string; scheduleId: string; projectId: string };
        isActive: boolean;
      };
    }
  ).functionSchedule;
  assert.match(input.id, /^[0-9a-f-]{36}$/);
  assert.equal(input.payload.scheduleId, input.id);
  assert.equal(input.payload.projectId, 'proj_1');
  assert.equal(input.functionDefinitionId, 'def_1');
  assert.equal(input.databaseId, 'db_1');
  assert.deepEqual(input.scheduleInfo, { rule: '0 9 * * *' });
  assert.equal(input.payload.prompt, 'summarize the day');
  assert.equal(input.isActive, true);
});

test('setActive patches isActive and normalizes the returned row', async () => {
  const { executor, calls } = stub([
    { updateFunctionSchedule: { functionSchedule: scheduleNode({ isActive: false }) } },
  ]);
  const schedule = await client(executor).setActive('sched_1', false);

  assert.equal(schedule?.isActive, false);
  assert.match(calls[0].document, /updateFunctionSchedule\(/);
  assert.deepEqual(calls[0].variables, {
    input: { id: 'sched_1', functionSchedulePatch: { isActive: false } },
  });
});

test('update rewrites name, rule, and prompt and keeps payload.scheduleId', async () => {
  const { executor, calls } = stub([
    { functionSchedules: { nodes: [{ payload: { prompt: 'old', scheduleId: 'sched_1' } }] } },
    {
      updateFunctionSchedule: {
        functionSchedule: scheduleNode({
          name: 'weekly digest',
          scheduleInfo: { rule: '0 9 * * 1' },
          payload: { prompt: 'summarize the week', scheduleId: 'sched_1' },
        }),
      },
    },
  ]);
  const schedule = await client(executor).update('sched_1', {
    name: 'weekly digest',
    rule: '0 9 * * 1',
    prompt: 'summarize the week',
  });

  assert.equal(schedule?.rule, '0 9 * * 1');
  assert.equal(schedule?.prompt, 'summarize the week');
  assert.deepEqual(calls[1].variables, {
    input: {
      id: 'sched_1',
      functionSchedulePatch: {
        name: 'weekly digest',
        scheduleInfo: { rule: '0 9 * * 1' },
        payload: { prompt: 'summarize the week', scheduleId: 'sched_1' },
      },
    },
  });
});

// The payload is one JSON column, so an edit that rewrote it from the form alone
// would drop the project the schedule was made for, and a later project delete
// would no longer find the schedule as that project's.
test('update keeps the payload fields it does not edit, such as the project', async () => {
  const { executor, calls } = stub([
    {
      functionSchedules: {
        nodes: [{ payload: { prompt: 'old', scheduleId: 'sched_1', projectId: 'proj_1' } }],
      },
    },
    { updateFunctionSchedule: { functionSchedule: scheduleNode() } },
  ]);
  await client(executor).update('sched_1', { name: 'n', rule: '0 9 * * *', prompt: 'new' });

  assert.deepEqual(calls[0].variables?.where, { id: { equalTo: 'sched_1' } });
  const patch = (
    calls[1].variables.input as { functionSchedulePatch: { payload: Record<string, unknown> } }
  ).functionSchedulePatch;
  assert.deepEqual(patch.payload, { prompt: 'new', scheduleId: 'sched_1', projectId: 'proj_1' });

  const gone = stub([{ functionSchedules: { nodes: [] } }]);
  assert.equal(
    await client(gone.executor).update('sched_1', { name: 'n', rule: 'r', prompt: 'p' }),
    null,
  );
  assert.equal(gone.calls.length, 1);
});

// A schedule made before schedules named a project gets one name, once. The
// write reads the payload again first, so a name another computer wrote wins.
test('setProjectIfUnset names a project only on a schedule that has none', async () => {
  const unnamed = stub([
    { functionSchedules: { nodes: [{ payload: { prompt: 'p', scheduleId: 'sched_1' } }] } },
    { updateFunctionSchedule: { functionSchedule: scheduleNode() } },
  ]);
  assert.equal(await client(unnamed.executor).setProjectIfUnset('sched_1', 'proj_1'), 'set');
  assert.deepEqual(unnamed.calls[1].variables, {
    input: {
      id: 'sched_1',
      functionSchedulePatch: {
        payload: { prompt: 'p', scheduleId: 'sched_1', projectId: 'proj_1' },
      },
    },
  });

  const named = stub([
    { functionSchedules: { nodes: [{ payload: { prompt: 'p', projectId: 'proj_2' } }] } },
  ]);
  assert.equal(await client(named.executor).setProjectIfUnset('sched_1', 'proj_1'), 'already-set');
  assert.equal(named.calls.length, 1);

  const gone = stub([{ functionSchedules: { nodes: [] } }]);
  assert.equal(await client(gone.executor).setProjectIfUnset('sched_1', 'proj_1'), 'gone');
});

test('list reads the project each schedule was made for, or null for an older one', async () => {
  const { executor } = stub([
    {
      functionSchedules: {
        nodes: [
          scheduleNode({
            id: 'mine',
            payload: { prompt: 'p', scheduleId: 'mine', projectId: 'proj_1' },
          }),
          scheduleNode({ id: 'older' }),
        ],
      },
    },
  ]);
  const schedules = await client(executor).list('db_1', 'def_1');
  assert.deepEqual(
    schedules.map((s) => [s.id, s.createdFor]),
    [
      ['mine', 'proj_1'],
      ['older', null],
    ],
  );
});

test('setActive returns null when the row is gone', async () => {
  const { executor } = stub([{ updateFunctionSchedule: null }]);
  assert.equal(await client(executor).setActive('sched_1', true), null);
});

test('remove issues the delete mutation', async () => {
  const { executor, calls } = stub([
    { deleteFunctionSchedule: { functionSchedule: { id: 'sched_1' } } },
  ]);
  assert.equal(await client(executor).remove('sched_1'), 'deleted');

  assert.match(calls[0].document, /deleteFunctionSchedule\(/);
  assert.deepEqual(calls[0].variables, { input: { id: 'sched_1' } });
});

// The backend answers a schedule that is gone, or that this account may only
// list, with NOT_FOUND (an older server: "No values were deleted"). A retry
// cannot change that, so it is an outcome for the caller to handle, not a
// failure.
test.each([
  ['NOT_FOUND', { message: 'Not found.', extensions: { code: 'NOT_FOUND', class: 'public' } }],
  [
    'the older message',
    {
      message:
        "No values were deleted in collection 'functionSchedules' because no values you can delete were found matching these criteria.",
    },
  ],
])('remove reports a schedule the backend deletes nothing for as not-deleted (%s)', async (_, error) => {
  const nothing: GqlExecutor = {
    async execute() {
      return { ok: false as const, data: null, errors: [error] };
    },
  };
  assert.equal(await client(nothing).remove('sched_1'), 'not-deleted');
});

test('remove still throws a masked server failure', async () => {
  const failing: GqlExecutor = {
    async execute() {
      const error = {
        message: 'An unexpected error occurred.',
        extensions: { code: 'INTERNAL_SERVER_ERROR', class: 'internal', errorId: '0123456789abcdef' },
      };
      return { ok: false as const, data: null, errors: [error] };
    },
  };
  await assert.rejects(client(failing).remove('sched_1'), { name: 'ComputeGqlError', kind: 'server' });
});

test('runOnce starts an execution and threads the scheduleId into the payload', async () => {
  const { executor, calls } = stub([{ databaseStartExecution: { result: 'exec_1' } }]);
  const executionId = await client(executor).runOnce('graph_1', {
    prompt: 'go',
    scheduleId: 'sched_1',
  });

  assert.equal(executionId, 'exec_1');
  assert.match(calls[0].document, /databaseStartExecution\(input: \$input\)/);
  assert.deepEqual(calls[0].variables, {
    input: { graphId: 'graph_1', inputPayload: { prompt: 'go', scheduleId: 'sched_1' } },
  });
});

test('runOnce omits scheduleId for a plain one-off', async () => {
  const { executor, calls } = stub([{ databaseStartExecution: { result: 'exec_1' } }]);
  await client(executor).runOnce('graph_1', { prompt: 'go' });

  assert.deepEqual(calls[0].variables, {
    input: { graphId: 'graph_1', inputPayload: { prompt: 'go' } },
  });
});

test('listFires normalizes payloads, newest first, with the default page size', async () => {
  const { executor, calls } = stub([
    {
      databaseFunctionGraphExecutions: {
        nodes: [
          {
            id: 'exec_1',
            status: 'completed',
            startedAt: '2026-09-21T01:00:00Z',
            completedAt: '2026-09-21T01:01:00Z',
            inputPayload: { prompt: 'go', scheduleId: 'sched_1' },
            outputPayload: { summary: 'done', thread_id: 'thread_1', run_id: 'run_1' },
          },
        ],
      },
    },
  ]);
  const fires = await client(executor).listFires('db_1', 'graph_1');

  assert.deepEqual(fires, [
    {
      executionId: 'exec_1',
      scheduleId: 'sched_1',
      prompt: 'go',
      status: 'completed',
      startedAt: '2026-09-21T01:00:00Z',
      completedAt: '2026-09-21T01:01:00Z',
      result: 'done',
      threadId: 'thread_1',
      runId: 'run_1',
    },
  ]);
  assert.deepEqual(calls[0].variables, {
    where: { databaseId: { equalTo: 'db_1' }, graphId: { equalTo: 'graph_1' } },
    orderBy: ['STARTED_AT_DESC'],
    first: 50,
  });
});

test('listFires nulls the ids on a pre-thread-output fire and a running fire', async () => {
  const { executor } = stub([
    {
      databaseFunctionGraphExecutions: {
        nodes: [
          {
            id: 'exec_old',
            status: 'completed',
            startedAt: '2026-09-20T00:00:00Z',
            completedAt: '2026-09-20T00:01:00Z',
            inputPayload: { prompt: 'earlier' },
            outputPayload: { summary: 'done before the graph exported thread ids' },
          },
          {
            id: 'exec_live',
            status: 'running',
            startedAt: '2026-09-21T00:00:00Z',
            completedAt: null,
            inputPayload: { prompt: 'go', scheduleId: 'sched_1' },
            outputPayload: null,
          },
        ],
      },
    },
  ]);
  const [old, live] = await client(executor).listFires('db_1', 'graph_1', 10);

  assert.equal(old.scheduleId, null);
  assert.equal(old.threadId, null);
  assert.equal(old.runId, null);
  assert.equal(old.result, 'done before the graph exported thread ids');
  assert.equal(live.status, 'running');
  assert.equal(live.result, null);
  assert.equal(live.completedAt, null);
});

test('list and listFires return empty arrays when the backend has no rows', async () => {
  const { executor } = stub([
    { functionSchedules: { nodes: [] } },
    { databaseFunctionGraphExecutions: null },
  ]);
  const gql = client(executor);
  assert.deepEqual(await gql.list('db_1', 'def_1'), []);
  assert.deepEqual(await gql.listFires('db_1', 'graph_1'), []);
});

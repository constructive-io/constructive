import assert from 'node:assert/strict';

import {
  CHAT_ASSISTANT,
  CLOUD_RUN_GRAPHS,
  CloudRunGql,
  type CloudRunGraph,
  EXECUTION_TIMEOUT,
  type GqlExecutor,
  hasEnded,
  JOB_DEADLINE_SECONDS,
  JOB_TIMEOUT_GRACE_SECONDS,
} from '../src';

type Call = { document: string; variables: Record<string, unknown> | undefined };
type Reply = { data: unknown } | { error: string };

function stub(replies: Reply[]): { executor: GqlExecutor; calls: Call[] } {
  const calls: Call[] = [];
  const executor: GqlExecutor = {
    async execute<T>(document: string, variables?: Record<string, unknown>) {
      calls.push({ document, variables });
      const reply = replies[calls.length - 1];
      if ('error' in reply) {
        return { ok: false as const, data: null, errors: [{ message: reply.error }] };
      }
      return { ok: true as const, data: reply.data as T, errors: undefined };
    },
  };
  return { executor, calls };
}

function client(executor: GqlExecutor): CloudRunGql {
  return new CloudRunGql({ endpoint: 'http://compute.localhost/graphql', bearer: 'k', executor });
}

const REPO = { repo: 'database-db_1/project', baseBranch: 'desktop/base/thr_1' };

const found = (id: string | null) => ({
  data: { databaseFunctionGraphs: { nodes: id ? [{ id }] : [] } },
});

test('ensureGraph reuses the database graph when it exists', async () => {
  const { executor, calls } = stub([found('graph_1')]);
  assert.equal(await client(executor).ensureGraph('db_1', 'start'), 'graph_1');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].variables?.where, {
    databaseId: { equalTo: 'db_1' },
    name: { equalTo: 'chat-code-task-bundle-v3' },
  });
});

test('ensureGraph imports one code_task graph wired to the prompt, thread, and repo', async () => {
  const { executor, calls } = stub([
    found(null),
    { data: { databaseImportGraphJson: { result: 'graph_new' } } },
  ]);
  assert.equal(await client(executor).ensureGraph('db_1', 'start'), 'graph_new');

  const input = calls[1].variables?.input as {
    databaseId: string;
    name: string;
    graphJson: {
      nodes: { name: string; type: string }[];
      edges: { src: { node: string; port: string }; dst: { node: string; port: string } }[];
    };
  };
  assert.equal(input.databaseId, 'db_1');
  assert.equal(input.name, 'chat-code-task-bundle-v3');
  const tasks = input.graphJson.nodes.filter((n) => n.type === 'agent:code_task');
  assert.equal(tasks.length, 1);
  // The Job deadline under the 6 h execution backstop: dropping the prop
  // silently brings back the backend's default 1 h kill.
  assert.deepEqual(tasks[0] && (tasks[0] as { props?: { name: string; value: number }[] }).props, [
    { name: 'active_deadline_seconds', value: JOB_DEADLINE_SECONDS },
  ]);
  assert.equal(JOB_DEADLINE_SECONDS + JOB_TIMEOUT_GRACE_SECONDS, EXECUTION_TIMEOUT.hours * 3600);
  const wired = input.graphJson.edges
    .filter((e) => e.dst.node === 'code_task')
    .map((e) => e.dst.port)
    .sort();
  assert.deepEqual(wired, ['base_branch', 'harness_bundle', 'park', 'prompt', 'repo', 'thread_id']);
});

// The backend refuses a graph with a node type that is not `category:name`
// (GRAPH_TYPE_INVALID), and reads ports only from the `core:` boundary nodes.
test('every graph names its node types as the backend accepts them', async () => {
  for (const graph of Object.keys(CLOUD_RUN_GRAPHS) as CloudRunGraph[]) {
    const { executor, calls } = stub([
      found(null),
      { data: { databaseImportGraphJson: { result: 'graph_new' } } },
    ]);
    await client(executor).ensureGraph('db_1', graph);
    const { graphJson } = calls[1].variables!.input as {
      graphJson: { nodes: { name: string; type: string }[] };
    };
    assert.deepEqual(
      graphJson.nodes.map((n) => [n.name, n.type]),
      [
        ...CLOUD_RUN_GRAPHS[graph].inputs.map((port) => [`in_${port}`, 'core:graphInput']),
        ['code_task', 'agent:code_task'],
        ['out_run_id', 'core:graphOutput'],
      ],
      graph,
    );
  }
});

test('ensureGraph adopts the winner when a concurrent import takes the name', async () => {
  const { executor } = stub([found(null), { error: 'duplicate key value' }, found('graph_won')]);
  assert.equal(await client(executor).ensureGraph('db_1', 'start'), 'graph_won');
});

test('ensureGraph rethrows an import failure with no winner', async () => {
  const { executor } = stub([found(null), { error: 'permission denied' }, found(null)]);
  await assert.rejects(client(executor).ensureGraph('db_1', 'start'), /permission denied/);
});

test('start runs the graph parked on the chat thread in its repo with the harness bundle, with a 6 hour timeout', async () => {
  const { executor, calls } = stub([{ data: { databaseStartExecution: { result: 'exec_1' } } }]);
  const id = await client(executor).start({
    graphId: 'graph_1',
    threadId: 'thr_1',
    prompt: 'hi',
    repo: REPO,
    harnessBundle: 'desktop',
  });

  assert.equal(id, 'exec_1');
  assert.match(calls[0].document, /databaseStartExecution/);
  assert.deepEqual(calls[0].variables, {
    input: {
      graphId: 'graph_1',
      inputPayload: {
        prompt: 'hi',
        thread_id: 'thr_1',
        park: true,
        repo: 'database-db_1/project',
        base_branch: 'desktop/base/thr_1',
        harness_bundle: 'desktop',
      },
      timeoutInterval: { hours: 6 },
    },
  });
});

test('start continues a run when it gets the run id', async () => {
  const { executor, calls } = stub([{ data: { databaseStartExecution: { result: 'exec_2' } } }]);
  await client(executor).start({
    graphId: 'graph_1',
    threadId: 'thr_1',
    prompt: 'hi',
    runId: 'run_1',
    repo: REPO,
    harnessBundle: 'desktop',
  });
  assert.deepEqual((calls[0].variables!.input as { inputPayload: unknown }).inputPayload, {
    prompt: 'hi',
    thread_id: 'thr_1',
    park: true,
    run_id: 'run_1',
    repo: 'database-db_1/project',
    base_branch: 'desktop/base/thr_1',
    harness_bundle: 'desktop',
  });
});

test('a prompt to one agent of the chat runs on its own graphs, which also take agent_id', async () => {
  for (const [graph, name, extra] of [
    ['start-agent', 'chat-code-task-agent-v1', ['agent_id']],
    ['resume-agent', 'chat-code-task-resume-agent-v1', ['agent_id', 'run_id']],
  ] as const) {
    const { executor, calls } = stub([
      found(null),
      { data: { databaseImportGraphJson: { result: 'graph_agent' } } },
    ]);
    assert.equal(await client(executor).ensureGraph('db_1', graph), 'graph_agent');
    const input = calls[1].variables!.input as {
      name: string;
      graphJson: { edges: { dst: { node: string; port: string } }[] };
    };
    assert.equal(input.name, name);
    const wired = input.graphJson.edges.filter((e) => e.dst.node === 'code_task').map((e) => e.dst.port);
    assert.deepEqual(
      wired.sort(),
      ['base_branch', 'harness_bundle', 'park', 'prompt', 'repo', 'thread_id', ...extra].sort(),
    );
  }

  const { executor, calls } = stub([{ data: { databaseStartExecution: { result: 'exec_3' } } }]);
  await client(executor).start({
    graphId: 'graph_agent',
    threadId: 'thr_1',
    prompt: 'hi',
    repo: REPO,
    harnessBundle: 'desktop',
    agentId: CHAT_ASSISTANT,
  });
  const { inputPayload } = calls[0].variables!.input as { inputPayload: Record<string, unknown> };
  assert.equal(inputPayload.agent_id, 'assistant');
});

test('execution reads the status and error of an execution', async () => {
  const { executor } = stub([
    {
      data: {
        databaseFunctionGraphExecutions: {
          nodes: [{ status: 'failed', errorMessage: 'EXECUTION_TIMEOUT' }],
        },
      },
    },
    { data: { databaseFunctionGraphExecutions: { nodes: [] } } },
  ]);
  const gql = client(executor);
  assert.deepEqual(await gql.execution('exec_1'), { status: 'failed', error: 'EXECUTION_TIMEOUT' });
  assert.equal(await gql.execution('exec_gone'), null);
});

test('cancel inserts a cancel request for the execution', async () => {
  const { executor, calls } = stub([
    { data: { createDatabaseFunctionGraphExecutionCancelRequest: { clientMutationId: null } } },
    { error: 'EXECUTION_NOT_FOUND' },
  ]);
  const gql = client(executor);
  await gql.cancel('exec_1');
  assert.match(calls[0].document, /createDatabaseFunctionGraphExecutionCancelRequest/);
  assert.deepEqual(calls[0].variables, {
    input: { databaseFunctionGraphExecutionCancelRequest: { executionId: 'exec_1' } },
  });
  await assert.rejects(gql.cancel('exec_gone'), /EXECUTION_NOT_FOUND/);
});

test('ensureGraph keeps a separate resume graph that also takes run_id', async () => {
  const { executor, calls } = stub([
    found(null),
    { data: { databaseImportGraphJson: { result: 'graph_resume' } } },
  ]);
  assert.equal(await client(executor).ensureGraph('db_1', 'resume'), 'graph_resume');
  assert.deepEqual(calls[0].variables?.where, {
    databaseId: { equalTo: 'db_1' },
    name: { equalTo: 'chat-code-task-resume-bundle-v3' },
  });
  const input = calls[1].variables?.input as {
    graphJson: {
      nodes: { name: string; type: string; props?: { name: string; value: number }[] }[];
      edges: { dst: { node: string; port: string } }[];
    };
  };
  const task = input.graphJson.nodes.find((n) => n.type === 'agent:code_task');
  assert.deepEqual(task?.props, [{ name: 'active_deadline_seconds', value: JOB_DEADLINE_SECONDS }]);
  const wired = input.graphJson.edges
    .filter((e) => e.dst.node === 'code_task')
    .map((e) => e.dst.port)
    .sort();
  assert.deepEqual(wired, [
    'base_branch',
    'harness_bundle',
    'park',
    'prompt',
    'repo',
    'run_id',
    'thread_id',
  ]);
});

test('a start has no client timeout, and the reads keep theirs', async () => {
  const signals: { query: string; signal: AbortSignal | null | undefined }[] = [];
  const fetch = (async (_input: unknown, init?: RequestInit) => {
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    signals.push({ query, signal: init?.signal });
    const data: Record<string, unknown> = query.includes('databaseStartExecution')
      ? { databaseStartExecution: { result: 'exec_1' } }
      : { databaseFunctionGraphExecutions: { nodes: [] } };
    return new Response(JSON.stringify({ data }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof globalThis.fetch;
  const gql = new CloudRunGql({ endpoint: 'http://compute.localhost/graphql', bearer: 'k', fetch });

  assert.equal(
    await gql.start({
      graphId: 'graph_1',
      threadId: 'thr_1',
      prompt: 'hi',
      repo: REPO,
      harnessBundle: 'desktop',
    }),
    'exec_1',
  );
  assert.equal(await gql.execution('exec_1'), null);

  const start = signals.find((s) => s.query.includes('databaseStartExecution'));
  const read = signals.find((s) => s.query.includes('databaseFunctionGraphExecutions'));
  assert.ok(start && read);
  assert.equal(start.signal ?? null, null);
  assert.ok(read.signal instanceof AbortSignal);
});

test('hasEnded treats a missing execution and terminal statuses as ended', () => {
  assert.equal(hasEnded(null), true);
  for (const status of ['completed', 'failed', 'cancelled']) {
    assert.equal(hasEnded({ status, error: null }), true);
  }
  for (const status of ['pending', 'running', 'unknown']) {
    assert.equal(hasEnded({ status, error: null }), false);
  }
});

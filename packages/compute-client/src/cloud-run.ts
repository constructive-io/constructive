import { createFetch } from '@constructive-io/fetch';
import { compute } from '@constructive-io/sdk';

import { fetchExecutor, type GqlExecutor, runOrm, timedFetch } from './executor';

// A cloud chat prompt runs as one `agent:code_task` node on the compute
// endpoint. `code_task` is a resource-runtime node, so it cannot be started on
// its own: each database gets one graph that wraps it, imported on first use.
// The gateway behind the node writes the run's agent_run row itself.
//
// A graph input with no value stalls the graph, and a stored graph keeps the
// ports it was imported with. So each set of inputs runs on its own graph: a
// resume also feeds `run_id`, and a prompt to one agent of the chat `agent_id`. Every run works in a repo and loads the harness
// bundle that `harness_bundle` names.
//
// A stored graph keeps the JSON it was imported with, so a change to a node
// needs a new graph name: `ensureGraph` reuses a graph by name, and an
// existing database would keep the old node under the old name.

export type CloudRunGraph = 'start' | 'resume' | 'start-agent' | 'resume-agent';

const START_INPUTS = ['prompt', 'thread_id', 'park', 'repo', 'base_branch', 'harness_bundle'];

export const CLOUD_RUN_GRAPHS: Record<CloudRunGraph, { name: string; inputs: string[] }> = {
  start: { name: 'chat-code-task-bundle-v3', inputs: START_INPUTS },
  resume: { name: 'chat-code-task-resume-bundle-v3', inputs: [...START_INPUTS, 'run_id'] },
  'start-agent': { name: 'chat-code-task-agent-v1', inputs: [...START_INPUTS, 'agent_id'] },
  'resume-agent': {
    name: 'chat-code-task-resume-agent-v1',
    inputs: [...START_INPUTS, 'run_id', 'agent_id'],
  },
};

/** The `agentId` that addresses the chat's own assistant in a chat with several agents. */
export const CHAT_ASSISTANT = 'assistant';

function graphJson(inputs: string[]) {
  return {
    context: 'function',
    nodes: [
      ...inputs.map((port) => ({
        name: `in_${port}`,
        type: 'core:graphInput',
        props: [{ name: 'portName', value: port }],
      })),
      {
        name: 'code_task',
        type: 'agent:code_task',
        props: [{ name: 'active_deadline_seconds', value: JOB_DEADLINE_SECONDS }],
      },
      {
        name: 'out_run_id',
        type: 'core:graphOutput',
        props: [{ name: 'portName', value: 'run_id' }],
      },
    ],
    edges: [
      ...inputs.map((port) => ({
        src: { node: `in_${port}`, port: 'value' },
        dst: { node: 'code_task', port },
      })),
      { src: { node: 'code_task', port: 'run_id' }, dst: { node: 'out_run_id', port: 'value' } },
    ],
  };
}

export const EXECUTION_TIMEOUT = { hours: 6 };

// The execution timeout is the backstop: the backend fails the execution at
// it. The Job deadline under it stops the work first, so a run dies on the
// Job's own error, not the backstop's.
export const JOB_TIMEOUT_GRACE_SECONDS = 300;
export const JOB_DEADLINE_SECONDS =
  EXECUTION_TIMEOUT.hours * 3600 - JOB_TIMEOUT_GRACE_SECONDS;

export type CloudRunGqlOptions = {
  endpoint: string;
  bearer: string;
  /** Injected in tests; defaults to the SDK's raw fetch adapter. */
  executor?: GqlExecutor;
  /** Injected in tests to fake the network under the default executors. */
  fetch?: typeof globalThis.fetch;
};

export type StartCloudRunArgs = {
  graphId: string;
  threadId: string;
  prompt: string;
  /** The idle run to continue, on a resume graph. A new run opens when absent. */
  runId?: string;
  /** The repository the run works in. */
  repo: { repo: string; baseBranch: string };
  /** The slug of the harness_bundle row that the run loads. */
  harnessBundle: string;
  /** The agent of the chat that the prompt is for, or `CHAT_ASSISTANT`, on an agent graph. */
  agentId?: string;
};

/** The graph execution a run row points at, as the compute endpoint reports it. */
export type ExecutionState = { status: string; error: string | null };

const ENDED_EXECUTION_STATUSES = new Set(['completed', 'failed', 'cancelled']);

export function hasEnded(execution: ExecutionState | null): boolean {
  return !execution || ENDED_EXECUTION_STATUSES.has(execution.status);
}

type ComputeClient = ReturnType<typeof compute.createClient>;

export class CloudRunGql {
  private db: ComputeClient;
  private startDb: ComputeClient;

  // A start has no client timeout: it is not idempotent, so a start that the
  // backend completes after a timeout reads as a failure, and a resend opens a
  // second Job.
  constructor(opts: CloudRunGqlOptions) {
    const base = opts.fetch ?? createFetch();
    this.db = compute.createClient({
      adapter: opts.executor ?? fetchExecutor(opts.endpoint, opts.bearer, timedFetch(base)),
    });
    this.startDb = compute.createClient({
      adapter: opts.executor ?? fetchExecutor(opts.endpoint, opts.bearer, base),
    });
  }

  async findGraph(databaseId: string, graph: CloudRunGraph): Promise<string | null> {
    const data = await runOrm(
      this.db.databaseFunctionGraph.findFirst({
        where: {
          databaseId: { equalTo: databaseId },
          name: { equalTo: CLOUD_RUN_GRAPHS[graph].name },
        },
        select: { id: true },
      }),
    );
    return data.databaseFunctionGraph?.id ?? null;
  }

  // Graph names are unique per database, so a client that loses a concurrent
  // import re-reads the winner's graph instead of failing.
  async ensureGraph(databaseId: string, graph: CloudRunGraph): Promise<string> {
    const existing = await this.findGraph(databaseId, graph);
    if (existing) return existing;
    const { name, inputs } = CLOUD_RUN_GRAPHS[graph];
    try {
      const data = await runOrm(
        this.db.mutation.databaseImportGraphJson(
          { input: { databaseId, name, graphJson: graphJson(inputs) } },
          { select: { result: true } },
        ),
      );
      const graphId = data.databaseImportGraphJson?.result;
      if (!graphId) throw new Error(`The backend imported no ${name} graph.`);
      return graphId;
    } catch (err) {
      const winner = await this.findGraph(databaseId, graph);
      if (winner) return winner;
      throw err;
    }
  }

  // `park` leaves the run idle when the turn ends, so a later execution with
  // its `run_id` rebuilds the session from the run log. The backend fails an
  // execution at its timeout while the Job goes on, so the timeout must outlast
  // any turn. Returns the execution id.
  async start(args: StartCloudRunArgs): Promise<string> {
    const inputPayload = {
      prompt: args.prompt,
      thread_id: args.threadId,
      park: true,
      ...(args.runId ? { run_id: args.runId } : {}),
      repo: args.repo.repo,
      base_branch: args.repo.baseBranch,
      harness_bundle: args.harnessBundle,
      ...(args.agentId ? { agent_id: args.agentId } : {}),
    };
    const data = await runOrm(
      this.startDb.mutation.databaseStartExecution(
        { input: { graphId: args.graphId, inputPayload, timeoutInterval: EXECUTION_TIMEOUT } },
        { select: { result: true } },
      ),
    );
    const executionId = data.databaseStartExecution?.result;
    if (!executionId) throw new Error('The backend started no execution.');
    return executionId;
  }

  async execution(executionId: string): Promise<ExecutionState | null> {
    const data = await runOrm(
      this.db.databaseFunctionGraphExecution.findOne({
        id: executionId,
        select: { status: true, errorMessage: true },
      }),
    );
    const node = data.databaseFunctionGraphExecution;
    return node ? { status: node.status, error: node.errorMessage ?? null } : null;
  }

  // The backend ends a pending or running execution and deletes its Jobs. It
  // ignores a request for an execution that already ended.
  async cancel(executionId: string): Promise<void> {
    await runOrm(
      this.db.databaseFunctionGraphExecutionCancelRequest.create({
        data: { executionId },
        select: { id: true },
      }),
    );
  }
}

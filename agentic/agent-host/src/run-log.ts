// The run log this host writes: the platform's own `agent_run`/`agent_event`
// tables through the agent GraphQL api, as `@agentic-kit/run-log`'s
// `RunLogStore` — the same store the Desktop's local runs and `pi-job-host`'s
// Job runs append to, so a run started on a machine reads back in the same
// RunsPanel with no relay in the middle. The run row's state is the client's
// view of where the agent is, so the host keeps it current on the same
// footing as any other `placement: 'local'` run.
//
// The table names are the client's too: the app plane is `agent_run`/`agent_event`,
// the org plane `org_agent_run`/`org_agent_event`. The host adopts a run and
// never opens one, so the thread table keeps the client's default.

import type { RunLogStore } from '@agentic-kit/run-log';
import type { GraphqlRunLogClient, RunSummary } from '@agentic-kit/run-log-client';
import {
  adoptLocalRun,
  createGraphqlRequest,
  createRunLogClient,
  markLocalRunFailed,
  markLocalRunIdle,
  markLocalRunRunning
} from '@agentic-kit/run-log-client';

import type { PlatformCredential } from './credentials';

/** The run plane's physical table names, when they are not the app-scope default. */
export interface RunLogTables {
  runTable: string;
  eventTable: string;
}

/** The run row's lifecycle as the host reports it. */
export interface HostRunState {
  /** The run exists and this host may write it; its current summary. */
  adopt(): Promise<RunSummary>;
  running(): Promise<void>;
  /** Ended without an error: prompts may follow on a later host. */
  idle(): Promise<void>;
  failed(error: unknown): Promise<void>;
}

export interface HostRunLog {
  store: RunLogStore;
  state: HostRunState;
}

export function graphqlRunState(client: GraphqlRunLogClient, runId: string): HostRunState {
  return {
    adopt: () => adoptLocalRun(client, runId),
    running: () => markLocalRunRunning(client, runId),
    idle: () => markLocalRunIdle(client, runId),
    failed: error => markLocalRunFailed(client, runId, error)
  };
}

export function platformRunLog(
  credential: PlatformCredential,
  runId: string,
  tables?: RunLogTables
): HostRunLog {
  const client = createRunLogClient({
    request: createGraphqlRequest({
      endpoint: credential.endpoint,
      headers: credential.headers
    }),
    ...(tables !== undefined ? { runTable: tables.runTable, eventTable: tables.eventTable } : {})
  });
  return { store: client, state: graphqlRunState(client, runId) };
}

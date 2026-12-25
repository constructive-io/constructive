import {
  assertRunEventRecord,
  cursorAfter,
  type RunLogCursor,
  type RunLogPage,
  type RunLogReadStore,
  START,
} from '@agentic-kit/run-log';
import type { RunStatus, StatusDetails } from '@agentic-kit/run-log-client';
import { createGraphqlRequest } from '@agentic-kit/run-log-client';
import { agent } from '@constructive-io/sdk';

export type { RunStatus };
export { PI_TRANSCRIPT_FORMAT, SUPPORTED_PI_TRANSCRIPT_VERSION as PI_TRANSCRIPT_VERSION } from '@agentic-kit/run-log';

export type RunInput = {
  threadId: string;
  status: RunStatus;
  placement: string;
  startedAt?: string;
};

export type RunPatch = StatusDetails & {
  status?: RunStatus;
  placement?: string;
  lastEventSeq?: number;
  finishedAt?: string;
  error?: string;
};

export type RemoteRun = {
  id: string;
  threadId: string;
  databaseId?: string | null;
  status: RunStatus;
  placement: string;
  lastEventSeq: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// Like the run, an event's tenant is derived server-side from its parent run.
export type EventInput = {
  runId: string;
  seq: number;
  recordedAt: string;
  transcriptFormat: string;
  transcriptVersion: number;
  entry: unknown;
};

export type RemoteEvent = {
  runId: string;
  seq: number;
  recordedAt: string | null;
};

async function runOrm<T>(call: { execute(): Promise<import('@constructive-io/sdk').api.QueryResult<T>> }): Promise<T> {
  const result = await call.execute();
  if (result.ok) return result.data;
  throw new Error(result.errors?.map((error) => error.message).join('; ') || 'Run log query failed');
}

const DEFAULT_READ_LIMIT = 200;

const RUN_SELECT = {
  id: true,
  threadId: true,
  databaseId: true,
  status: true,
  placement: true,
  lastEventSeq: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const EVENT_SELECT = { runId: true, seq: true, recordedAt: true } as const;

const EVENT_RECORD_SELECT = {
  ...EVENT_SELECT,
  transcriptFormat: true,
  transcriptVersion: true,
  entry: true,
} as const;

// The `(run_id, seq)` UNIQUE constraint is the append race guard, and Postgres
// reports it as a plain duplicate-key error rather than a typed code the GraphQL
// layer preserves — so the text is what the retry path has to match on.
// `last_event_seq` can come back as a number or a BigInt string depending on the
// column's wire type, so normalize either way.
function toSeq(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// The generated row type makes every column nullable; RemoteRun says which ones
// the backend fills.
function normalizeRun(run: { [K in keyof RemoteRun]?: unknown }): RemoteRun {
  return { ...(run as RemoteRun), lastEventSeq: toSeq(run.lastEventSeq) };
}

export class RunLogGql implements RunLogReadStore {
  private db: ReturnType<typeof agent.createClient>;

  constructor(opts: { endpoint: string; bearer: string }) {
    const request = createGraphqlRequest({
      endpoint: opts.endpoint,
      headers: () => ({ Authorization: 'Bearer ' + opts.bearer }),
    });
    this.db = agent.createClient({
      adapter: {
        async execute<T>(document: string, variables?: Record<string, unknown>) {
          return { ok: true, data: await request<T>(document, variables), errors: undefined };
        },
      },
    });
  }

  async createRun(input: RunInput): Promise<RemoteRun> {
    const data = await runOrm(this.db.agentRun.create({ data: input, select: RUN_SELECT }));
    return normalizeRun(data.createAgentRun.agentRun);
  }

  // An update against a row that no longer exists resolves to a null record with
  // no GraphQL error at all, so null is the caller's only "row is gone" signal.
  async updateRun(id: string, patch: RunPatch): Promise<RemoteRun | null> {
    const data = await runOrm(
      this.db.agentRun.update({ where: { id }, data: patch, select: RUN_SELECT }),
    );
    const run = data.updateAgentRun?.agentRun;
    return run ? normalizeRun(run) : null;
  }

  async getRun(id: string): Promise<RemoteRun | null> {
    const data = await runOrm(this.db.agentRun.findOne({ id, select: RUN_SELECT }));
    return data.agentRun ? normalizeRun(data.agentRun) : null;
  }

  // Every run of a thread, oldest first: a chat spans more than one run when an
  // earlier run ended terminal and the writer opened a fresh one.
  async listRuns(threadId: string): Promise<RemoteRun[]> {
    const runs: RemoteRun[] = [];
    for (;;) {
      const data = await runOrm(
        this.db.agentRun.findMany({
          select: RUN_SELECT,
          where: { threadId: { equalTo: threadId } },
          orderBy: ['CREATED_AT_ASC', 'ID_ASC'],
          first: DEFAULT_READ_LIMIT,
          offset: runs.length,
        }),
      );
      const page = data.agentRuns?.nodes ?? [];
      runs.push(...page.map(normalizeRun));
      if (page.length < DEFAULT_READ_LIMIT) return runs;
    }
  }

  async appendEvent(input: EventInput): Promise<RemoteEvent> {
    const data = await runOrm(
      this.db.agentEvent.create({
        data: { ...input, entry: input.entry as Record<string, unknown> },
        select: EVENT_SELECT,
      }),
    );
    return data.createAgentEvent.agentEvent as RemoteEvent;
  }

  // The `RunLogReadStore` contract, so `readAll` and `projectSession` from
  // `@agentic-kit/run-log` work against the platform log. A page is the window
  // after the cursor, ascending: what the store reads to skip entries a prior
  // attempt already wrote, and what a restore pages through.
  async read(
    runId: string,
    cursor: RunLogCursor = START,
    limit = DEFAULT_READ_LIMIT,
  ): Promise<RunLogPage> {
    const data = await runOrm(
      this.db.agentEvent.findMany({
        select: EVENT_RECORD_SELECT,
        where: { runId: { equalTo: runId }, seq: { greaterThan: cursor.afterSeq } },
        orderBy: ['SEQ_ASC'],
        first: limit,
      }),
    );
    const records = (data.agentEvents?.nodes ?? []).map((node) =>
      assertRunEventRecord(normalizeRecord(node)),
    );
    return { records, cursor: cursorAfter(records, cursor) };
  }
}

// `seq` and `transcriptVersion` can come back as BigInt strings, like
// `lastEventSeq` does.
function normalizeRecord(node: unknown): unknown {
  if (!node || typeof node !== 'object') return node;
  const row = node as Record<string, unknown>;
  return {
    ...row,
    seq: toSeq(row.seq),
    transcriptVersion: toSeq(row.transcriptVersion),
  };
}

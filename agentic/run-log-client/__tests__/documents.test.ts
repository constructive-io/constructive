import {
  advanceRunDocument,
  appendDocument,
  changedSubscriptionDocument,
  changedSubscriptionField,
  createGraphqlRequest,
  createRealtimeWakeup,
  createRunDocument,
  createThreadDocument,
  EVENT_FIELDS,
  eventsDocument,
  followRun,
  GraphqlRunLogClient,
  RUN_FIELDS,
  runDocument,
  runLogNames,
  type RunLogWsClient,
  runsDocument,
  type RunView,
  serverAppendDocument,
  updateThreadDocument,
} from '../src';
import { fakeApi, messageEntry, RUN_ID } from './fake-api';

const defaultNames = runLogNames();
const orgNames = runLogNames(
  'org_agent_run',
  'org_agent_event',
  'org_agent_thread'
);

const assertBalancedBraces = (doc: string) => {
  let depth = 0;
  for (const ch of doc) {
    if (ch === '{') depth += 1;
    if (ch === '}') depth -= 1;
    expect(depth).toBeGreaterThanOrEqual(0);
  }
  expect(depth).toBe(0);
};

describe('typed document builders', () => {
  it('emits well-formed GraphQL operations for every run-log document (default and org-scoped)', () => {
    for (const names of [defaultNames, orgNames]) {
      for (const hasThreadStatus of [false, true]) {
        assertBalancedBraces(runsDocument(names, hasThreadStatus));
        assertBalancedBraces(runDocument(names, hasThreadStatus));
        assertBalancedBraces(createRunDocument(names, hasThreadStatus));
        assertBalancedBraces(createThreadDocument(names, hasThreadStatus));
        assertBalancedBraces(advanceRunDocument(names, hasThreadStatus));
        assertBalancedBraces(updateThreadDocument(names, hasThreadStatus));
      }
      assertBalancedBraces(eventsDocument(names));
      assertBalancedBraces(appendDocument(names));
      assertBalancedBraces(serverAppendDocument(names));
      assertBalancedBraces(changedSubscriptionDocument(names));
      assertBalancedBraces(
        changedSubscriptionDocument(names, 'onCustomEventChanged')
      );
    }
  });

  it('orders runs by CREATED_AT_DESC and omits totalCount', () => {
    const doc = runsDocument(orgNames, true);
    expect(doc).toContain(
      'query Runs($first: Int!, $where: OrgAgentRunFilter)'
    );
    expect(doc).toContain(
      'orgAgentRuns(first: $first, where: $where, orderBy: [CREATED_AT_DESC])'
    );
    expect(doc).toContain('statusReason');
    expect(doc).toContain('statusNote');
    expect(doc).toContain('statusChangedAt');
    expect(doc).not.toContain('totalCount');

    const withoutStatus = runsDocument(defaultNames, false);
    expect(withoutStatus).not.toContain('statusReason');
  });

  it('reads a single run with inline first: 1 and required filter', () => {
    const doc = runDocument(defaultNames, false);
    expect(doc).toContain('query Run($where: AgentRunFilter!)');
    expect(doc).toContain('agentRuns(first: 1, where: $where)');
    expect(doc).not.toContain('totalCount');
  });

  it('orders events strictly ascending by SEQ_ASC', () => {
    const doc = eventsDocument(orgNames);
    expect(doc).toContain(
      'query RunEvents($first: Int!, $where: OrgAgentEventFilter!)'
    );
    expect(doc).toContain(
      'orgAgentEvents(first: $first, where: $where, orderBy: [SEQ_ASC])'
    );
    expect(doc).toContain('runId');
    expect(doc).toContain('seq');
    expect(doc).toContain('recordedAt');
    expect(doc).toContain('transcriptFormat');
    expect(doc).toContain('transcriptVersion');
    expect(doc).toContain('entry');
    expect(doc).not.toContain('totalCount');
  });

  it('builds client-side append and server-owned append mutations from metadata names', () => {
    const clientAppend = appendDocument(orgNames);
    expect(clientAppend).toContain(
      'mutation AppendRunEvent($input: CreateOrgAgentEventInput!)'
    );
    expect(clientAppend).toContain('createOrgAgentEvent(input: $input)');
    expect(clientAppend).toContain('orgAgentEvent {');

    const serverAppend = serverAppendDocument(orgNames);
    expect(serverAppend).toContain(
      'mutation ServerAppendRunEvents($input: OrgAgentEventAppendInput!)'
    );
    expect(serverAppend).toContain(
      'append: orgAgentEventAppend(input: $input)'
    );
    expect(serverAppend).toContain('result');
  });

  it('builds thread create and update mutations with status metadata only when enabled', () => {
    const createWithout = createThreadDocument(defaultNames, false);
    expect(createWithout).toContain(
      'mutation CreateThread($input: CreateAgentThreadInput!)'
    );
    expect(createWithout).not.toContain('statusReason');
    expect(createWithout).not.toContain('status\n');

    const createWith = createThreadDocument(orgNames, true);
    expect(createWith).toContain(
      'mutation CreateThread($input: CreateOrgAgentThreadInput!)'
    );
    expect(createWith).toContain('statusReason');

    const updateWithout = updateThreadDocument(defaultNames, false);
    expect(updateWithout).toContain(
      'mutation UpdateThread($input: UpdateAgentThreadInput!)'
    );
    expect(updateWithout).toContain('updateAgentThread(input: $input)');
    expect(updateWithout).toContain('status');
    expect(updateWithout).not.toContain('statusReason');

    const updateWith = updateThreadDocument(orgNames, true);
    expect(updateWith).toContain(
      'mutation UpdateThread($input: UpdateOrgAgentThreadInput!)'
    );
    expect(updateWith).toContain('updateOrgAgentThread(input: $input)');
    expect(updateWith).toContain('statusReason');
    expect(updateWith).toContain('statusNote');
    expect(updateWith).toContain('statusChangedAt');
  });

  it('builds realtime subscription documents from metadata names and explicit overrides', () => {
    expect(changedSubscriptionField(defaultNames)).toBe('onAgentEventChanged');
    expect(changedSubscriptionField(orgNames)).toBe('onOrgAgentEventChanged');

    const orgDoc = changedSubscriptionDocument(orgNames);
    expect(orgDoc).toContain('subscription RunEventChanged');
    expect(orgDoc).toContain('onOrgAgentEventChanged {');
    expect(orgDoc).toContain('event');
    expect(orgDoc).toContain('orgAgentEvent {');
    expect(orgDoc).toContain('__typename');

    const overrideDoc = changedSubscriptionDocument(
      orgNames,
      'onMetaRealtimeEvent'
    );
    expect(overrideDoc).toContain('onMetaRealtimeEvent {');
  });
});

describe('event ordering and host/Desktop compatibility', () => {
  it('preserves strict monotonic seq ordering across paged cursor reads and duplicate realtime wakeups', async () => {
    const api = fakeApi();
    const client = new GraphqlRunLogClient({
      request: api.request,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    await client.append(RUN_ID, [
      messageEntry('m1', 'first'),
      messageEntry('m2', 'second', 'm1'),
      messageEntry('m3', 'third', 'm2'),
    ]);

    let wsSink:
      | {
          next: (v: { data?: unknown }) => void;
          error: (e: unknown) => void;
          complete: () => void;
        }
      | undefined;
    let subscribedQuery = '';
    const wsClient: RunLogWsClient = {
      subscribe(payload, sink) {
        subscribedQuery = payload.query;
        wsSink = sink;
        return () => undefined;
      },
    };

    const wakeup = createRealtimeWakeup({
      client: wsClient,
      names: defaultNames,
    });

    const iterator = followRun(client, RUN_ID, {
      limit: 2,
      sleep: () => new Promise<void>(() => undefined),
      waitForChange: wakeup.waitForChange,
    });

    const firstView = (await iterator.next()).value as RunView;
    expect(firstView.records.map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(subscribedQuery).toContain('subscription RunEventChanged');
    expect(subscribedQuery).toContain('onAgentEventChanged');

    // Append more events and fire duplicate realtime wakeups; cursor reads must
    // still produce strictly increasing, deduplicated sequence numbers.
    await client.append(RUN_ID, [
      messageEntry('m4', 'fourth', 'm3'),
      messageEntry('m5', 'fifth', 'm4'),
    ]);
    wsSink?.next({ data: { onAgentEventChanged: { event: 'insert' } } });
    wsSink?.next({ data: { onAgentEventChanged: { event: 'insert' } } });

    const secondView = (await iterator.next()).value as RunView;
    expect(secondView.records.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(secondView.cursor).toEqual({ afterSeq: 5 });

    wakeup.close();
    await iterator.return();
  });

  it('executes org-scoped thread/run/event lifecycle with updateThread and server-owned append', async () => {
    const queries: string[] = [];
    const storedEvents: Array<{
      runId: string;
      seq: number;
      recordedAt: string;
      transcriptFormat: string;
      transcriptVersion: number;
      entry: unknown;
    }> = [];

    const client = new GraphqlRunLogClient({
      request: async <T>(query: string, variables?: Record<string, unknown>) => {
        queries.push(query);
        const input = (variables?.input ?? {}) as Record<string, unknown>;
        if (query.includes('mutation CreateThread')) {
          return {
            createOrgAgentThread: {
              orgAgentThread: {
                id: 'thread-org-1',
                title: 'Org thread',
                createdAt: '2026-01-01T00:00:00.000Z',
                status: 'working',
                statusReason: null,
                statusNote: null,
                statusChangedAt: null,
              },
            },
          } as T;
        }
        if (query.includes('mutation UpdateThread')) {
          const patch = input.orgAgentThreadPatch as Record<string, unknown>;
          return {
            updateOrgAgentThread: {
              orgAgentThread: {
                id: input.id,
                title: 'Org thread',
                createdAt: '2026-01-01T00:00:00.000Z',
                status: patch.status,
                statusReason: patch.statusReason ?? null,
                statusNote: patch.statusNote ?? null,
                statusChangedAt: '2026-01-01T00:00:05.000Z',
              },
            },
          } as T;
        }
        if (query.includes('mutation CreateRun')) {
          return {
            createOrgAgentRun: {
              orgAgentRun: {
                id: RUN_ID,
                threadId: 'thread-org-1',
                actorId: null,
                entityId: null,
                status: 'running',
                placement: 'local',
                executionId: null,
                repoUrl: null,
                branch: null,
                baseCommit: null,
                headCommit: null,
                lastEventSeq: 0,
                attempt: 1,
                parentRunId: null,
                error: null,
                artifacts: null,
                deadlineAt: null,
                startedAt: null,
                finishedAt: null,
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            },
          } as T;
        }
        if (query.includes('mutation ServerAppendRunEvents')) {
          const events = (input.events ?? []) as Array<Record<string, unknown>>;
          const result: Array<{ inserted: boolean; record: unknown }> = [];
          for (const ev of events) {
            const record = {
              runId: input.targetRunId as string,
              seq: storedEvents.length + 1,
              recordedAt: ev.recordedAt as string,
              transcriptFormat: ev.transcriptFormat as string,
              transcriptVersion: ev.transcriptVersion as number,
              entry: ev.entry,
            };
            storedEvents.push(record);
            result.push({ inserted: true, record });
          }
          return {
            append: { result },
          } as T;
        }
        if (query.includes('query RunEvents')) {
          return {
            orgAgentEvents: {
              nodes: storedEvents,
            },
          } as T;
        }
        if (query.includes('mutation AdvanceRun')) {
          const patch = input.orgAgentRunPatch as Record<string, unknown>;
          return {
            updateOrgAgentRun: {
              orgAgentRun: {
                id: input.id,
                threadId: 'thread-org-1',
                actorId: null,
                entityId: null,
                status: patch.status,
                placement: 'local',
                executionId: null,
                repoUrl: null,
                branch: null,
                baseCommit: null,
                headCommit: null,
                lastEventSeq: storedEvents.length,
                attempt: 1,
                parentRunId: null,
                error: null,
                artifacts: null,
                deadlineAt: null,
                startedAt: null,
                finishedAt: patch.finishedAt ?? null,
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            },
          } as T;
        }
        throw new Error(`Unexpected query: ${query}`);
      },
      runTable: 'org_agent_run',
      eventTable: 'org_agent_event',
      threadTable: 'org_agent_thread',
      hasThreadStatus: true,
      serverOwnedAppend: true,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    const thread = await client.createThread({ title: 'Org thread' });
    const updatedThread = await client.updateThread(thread.id, {
      status: 'waiting',
      statusReason: 'approval',
      statusNote: 'Waiting on review',
    });
    expect(updatedThread.id).toBe(thread.id);
    expect(updatedThread.status).toBe('waiting');

    const run = await client.createRun({
      threadId: thread.id,
      placement: 'local',
      status: 'running',
    });
    const appended = await client.append(run.id, [
      messageEntry('e1', 'hello'),
      messageEntry('e2', 'world', 'e1'),
    ]);
    expect(appended.map((r) => r.seq)).toEqual([1, 2]);

    const page = await client.read(run.id, { afterSeq: 0 }, 10);
    expect(page.records.map((r) => r.seq)).toEqual([1, 2]);
    expect(page.cursor).toEqual({ afterSeq: 2 });

    const advanced = await client.updateRun(run.id, {
      status: 'succeeded',
      finishedAt: '2026-01-01T00:01:00.000Z',
    });
    expect(advanced.status).toBe('succeeded');

    expect(queries).toHaveLength(6);
    expect(queries[0]).toContain('createOrgAgentThread');
    expect(queries[1]).toContain('updateOrgAgentThread');
    expect(queries[2]).toContain('createOrgAgentRun');
    expect(queries[3]).toContain('append: orgAgentEventAppend');
    expect(queries[4]).toContain('orderBy: [SEQ_ASC]');
    expect(queries[5]).toContain('updateOrgAgentRun');
  });

  it('keeps public exports expected by host-daemon, conversation-sync, and Desktop consumers', () => {
    expect(typeof createGraphqlRequest).toBe('function');
    expect(typeof GraphqlRunLogClient).toBe('function');
    expect(typeof followRun).toBe('function');
    expect(typeof createRealtimeWakeup).toBe('function');
    expect(RUN_FIELDS).toContain('lastEventSeq');
    expect(EVENT_FIELDS).toContain('transcriptFormat');
  });
});

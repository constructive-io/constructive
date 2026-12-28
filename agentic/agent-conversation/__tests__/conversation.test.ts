import { createGraphQLConversationClient } from '../src/graphql-conversation';
import { Inbox, isApprovalEvent } from '../src/inbox';
import { requestApproval, respondToApproval, textPart, toolPart } from '../src/parts';
import { TaskWriter } from '../src/tasks';
import { loadOrCreateThread, ThreadNotFoundError } from '../src/thread';
import { toolPartOf, Transcript } from '../src/transcript';
import { FakeAgentApi } from './fake-client';

const DATABASE_ID = '00000000-0000-0000-0000-0000000000db';
const THREAD_FIELDS = 'id title status mode model systemPrompt agentId createdAt';
const MESSAGE_FIELDS = 'id threadId authorRole agentId actorId model parts createdAt';
const TASK_FIELDS = 'id description status orderIndex';

// The transcript, the inbox and the task writer take a conversation client
// rather than a GraphQL client: the thread and the attribution belong to the
// client, so nothing they are handed can name another conversation.
const conversation = (api: FakeAgentApi, threadId: string) =>
  createGraphQLConversationClient({
    client: api,
    threadId,
    actorId: 'actor-1',
  });

describe('thread load/create', () => {
  it('creates a thread when the run carries none', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({
      client: api,
      databaseId: DATABASE_ID,
      title: 'Fix the login bug',
      agentId: 'agent-1',
      ownerId: 'owner-1',
      mode: 'agent',
    });
    expect(thread.title).toBe('Fix the login bug');
    expect(api.threads.get(thread.id)).toBeDefined();
    expect(api.requests[0]).toEqual({
      query: expect.stringContaining(`createAgentThread(input: $input) { agentThread { ${THREAD_FIELDS} }`),
      variables: {
        input: {
          agentThread: {
            databaseId: DATABASE_ID,
            title: 'Fix the login bug',
            agentId: 'agent-1',
            ownerId: 'owner-1',
            mode: 'agent',
          },
        },
      },
    });
  });

  it('loads the thread it was pointed at', async () => {
    const api = new FakeAgentApi();
    const created = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const loaded = await loadOrCreateThread({
      client: api,
      databaseId: DATABASE_ID,
      threadId: created.id,
    });
    expect(loaded.id).toBe(created.id);
    expect(api.requests[1]).toEqual({
      query: expect.stringContaining(`agentThreads(where: $where, first: $first) { nodes { ${THREAD_FIELDS} }`),
      variables: { where: { id: { equalTo: created.id } }, first: 1 },
    });
  });

  it('throws rather than inventing a thread that does not exist', async () => {
    const api = new FakeAgentApi();
    await expect(
      loadOrCreateThread({ client: api, databaseId: DATABASE_ID, threadId: 'nope' })
    ).rejects.toThrow(ThreadNotFoundError);
  });

  it('propagates the transport error without wrapping it', async () => {
    const api = new FakeAgentApi();
    const error = new Error('tenant API unavailable');
    jest.spyOn(api, 'request').mockRejectedValueOnce(error);
    await expect(loadOrCreateThread({ client: api, databaseId: DATABASE_ID })).rejects.toBe(error);
  });

  it('throws when the create payload contains no thread', async () => {
    const api = new FakeAgentApi();
    jest.spyOn(api, 'request').mockResolvedValueOnce({ createAgentThread: null });
    await expect(loadOrCreateThread({ client: api, databaseId: DATABASE_ID }))
      .rejects.toThrow('createAgentThread returned no thread');
  });
});

describe('transcript', () => {
  it('appends prose and rewrites a tool part in place', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const transcript = new Transcript(conversation(api, thread.id), { model: 'gpt-5' });

    const text = await transcript.appendText('working on it');
    expect(text).toMatchObject({ authorRole: 'assistant', model: 'gpt-5' });

    const part = toolPart({ toolName: 'apply_migration', toolCallId: 'c1', input: {} });
    const message = await transcript.appendToolPart(part);
    await transcript.updateToolPart(message.id, requestApproval(part, 'a1'));

    const stored = api.messages.find((m) => m.id === message.id)!;
    expect(toolPartOf(stored as never)).toMatchObject({
      state: 'approval-requested',
      approval: { id: 'a1' },
    });
    expect(api.requests[1]).toEqual({
      query: expect.stringContaining(`createAgentMessage(input: $input) { agentMessage { ${MESSAGE_FIELDS} }`),
      variables: {
        input: {
          agentMessage: {
            threadId: thread.id, authorRole: 'assistant', actorId: 'actor-1',
            model: 'gpt-5', parts: [textPart('working on it')],
          },
        },
      },
    });
    expect(api.requests[3]).toEqual({
      query: expect.stringContaining(`updateAgentMessage(input: $input) { agentMessage { ${MESSAGE_FIELDS} }`),
      variables: {
        input: { id: message.id, agentMessagePatch: { parts: [requestApproval(part, 'a1')] } },
      },
    });
  });

  it('throws when a message write returns no message', async () => {
    const api = new FakeAgentApi();
    const client = conversation(api, 'thread-1');
    jest.spyOn(api, 'request').mockResolvedValueOnce({ createAgentMessage: null });
    await expect(client.appendMessage({ authorRole: 'user', parts: [] }))
      .rejects.toThrow('createAgentMessage returned no message');
    await expect(client.updateMessage({ messageId: 'missing', parts: [] }))
      .rejects.toThrow('updateAgentMessage returned no message for missing');
  });
});

describe('inbox', () => {
  it('classifies user turns, approvals and cancels, once each', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const inbox = new Inbox({ client: conversation(api, thread.id), since: thread.createdAt! });

    api.addUserMessage(thread.id, [textPart('also rename the button')]);
    const requested = requestApproval(
      toolPart({ toolName: 'apply_migration', toolCallId: 'c1', input: {} }),
      'a1'
    );
    api.addUserMessage(thread.id, [respondToApproval(requested, { approved: false, reason: 'no' })]);
    api.addUserMessage(thread.id, [textPart('/cancel')]);

    const events = await inbox.poll();
    expect(events.map((e) => e.kind)).toEqual(['user-turn', 'approval', 'cancel']);
    expect(events[1]).toMatchObject({ toolCallId: 'c1', approved: false, reason: 'no' });
    expect(await inbox.poll()).toEqual([]);
    expect(api.requests[1]).toEqual({
      query: expect.stringContaining(
        `agentMessages(where: $where, orderBy: $orderBy, first: $first) { nodes { ${MESSAGE_FIELDS} }`
      ),
      variables: {
        where: { threadId: { equalTo: thread.id }, createdAt: { greaterThan: thread.createdAt } },
        orderBy: ['CREATED_AT_ASC'],
        first: 200,
      },
    });
  });

  it('ignores the agent\u2019s own messages', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const transcript = new Transcript(conversation(api, thread.id));
    const inbox = new Inbox({ client: conversation(api, thread.id), since: thread.createdAt! });

    await transcript.appendText('thinking');
    expect(await inbox.poll()).toEqual([]);
  });

  it('rejects a decision message that carries no decision', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const inbox = new Inbox({ client: conversation(api, thread.id), since: thread.createdAt! });
    api.addUserMessage(thread.id, [
      { ...toolPart({ toolName: 't', toolCallId: 'c1', input: {} }), state: 'approval-responded' },
    ]);
    await expect(inbox.poll()).rejects.toThrow(/carries no decision/);
  });

  it('waits for an approval, keeping the turns it was not waiting for', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    let ticks = 0;
    const inbox = new Inbox({
      client: conversation(api, thread.id),
      since: thread.createdAt!,
      pollIntervalMs: 1,
      sleep: async () => {
        ticks += 1;
        if (ticks === 1) api.addUserMessage(thread.id, [textPart('one more thing')]);
        if (ticks === 2) {
          const requested = requestApproval(
            toolPart({ toolName: 'apply_migration', toolCallId: 'c1', input: {} }),
            'a1'
          );
          api.addUserMessage(thread.id, [respondToApproval(requested, { approved: true })]);
        }
      },
    });

    const result = await inbox.waitFor(isApprovalEvent, { timeoutMs: 10_000 });
    expect(result.event).toMatchObject({ toolCallId: 'c1', approved: true });
    expect(result.others.map((e) => e.kind)).toEqual(['user-turn']);
  });

  it('reports a cancel instead of waiting out the timeout', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const inbox = new Inbox({
      client: conversation(api, thread.id),
      since: thread.createdAt!,
      pollIntervalMs: 1,
      sleep: async () => {
        api.addUserMessage(thread.id, [textPart('/stop')]);
      },
    });

    const result = await inbox.waitFor(isApprovalEvent, { timeoutMs: 10_000 });
    expect(result.event).toBeNull();
    expect(result.cancelled).toMatchObject({ kind: 'cancel' });
  });

  it('gives up at the deadline', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    let now = 0;
    const inbox = new Inbox({
      client: conversation(api, thread.id),
      since: thread.createdAt!,
      pollIntervalMs: 1,
      sleep: async () => {
        now += 500;
      },
    });

    const result = await inbox.waitFor(isApprovalEvent, { timeoutMs: 1000, now: () => now });
    expect(result).toMatchObject({ event: null, cancelled: null });
  });
});

describe('task writer', () => {
  it('inserts new todos, patches moved ones and leaves the rest alone', async () => {
    const api = new FakeAgentApi();
    const thread = await loadOrCreateThread({ client: api, databaseId: DATABASE_ID });
    const writer = new TaskWriter({ client: conversation(api, thread.id) });

    await writer.sync([
      { description: 'read the code', status: 'in_progress' },
      { description: 'write the fix', status: 'pending' },
    ]);
    api.operations.length = 0;

    await writer.sync([
      { description: 'read the code', status: 'completed' },
      { description: 'write the fix', status: 'pending' },
      { description: 'run the tests', status: 'pending' },
    ]);

    expect(api.operations).toEqual(['updateAgentTask', 'createAgentTask']);
    expect(api.requests.at(-2)).toEqual({
      query: expect.stringContaining(`updateAgentTask(input: $input) { agentTask { ${TASK_FIELDS} }`),
      variables: { input: { id: api.tasks[0].id, agentTaskPatch: { status: 'completed', orderIndex: 0 } } },
    });
    expect(api.tasks.map((t) => [t.description, t.status, t.orderIndex])).toEqual([
      ['read the code', 'completed', 0],
      ['write the fix', 'pending', 1],
      ['run the tests', 'pending', 2],
    ]);
    expect(api.tasks.every((t) => t.parentColumn === 'threadId' && t.parentId === thread.id)).toBe(
      true
    );
  });

  it('writes a plan parent without sending a thread ID', async () => {
    const api = new FakeAgentApi();
    const client = createGraphQLConversationClient({
      client: api,
      threadId: 'thread-1',
      taskParent: { column: 'planId', id: 'plan-1' },
      taskSource: 'custom',
      actorId: 'actor-1',
    });
    await client.createTask({ description: 'Verify output', status: 'failed', orderIndex: 2, error: 'no output' });
    expect(api.requests[0]).toEqual({
      query: expect.stringContaining(`createAgentTask(input: $input) { agentTask { ${TASK_FIELDS} }`),
      variables: {
        input: {
          agentTask: {
            planId: 'plan-1', description: 'Verify output', status: 'failed', orderIndex: 2,
            error: 'no output', source: 'custom', actorId: 'actor-1',
          },
        },
      },
    });
  });

  it('throws when a task write returns no task', async () => {
    const api = new FakeAgentApi();
    const client = conversation(api, 'thread-1');
    jest.spyOn(api, 'request')
      .mockResolvedValueOnce({ createAgentTask: null })
      .mockResolvedValueOnce({ updateAgentTask: null });
    await expect(client.createTask({ description: 'Verify output', status: 'pending', orderIndex: 0 }))
      .rejects.toThrow('createAgentTask returned no task for "Verify output"');
    await expect(client.updateTask({ taskId: 'missing', status: 'failed', orderIndex: 0 }))
      .rejects.toThrow('updateAgentTask returned no task for missing');
  });
});

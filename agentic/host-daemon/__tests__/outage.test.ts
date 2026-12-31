import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness, type ScriptedTurnHandler } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { createRunLogSyncMirror } from '../src/sync-mirror';
import { ConstructiveTunnelTransport } from '../src/tunnel-transport';
import type { HostChatSnapshot, HostWorkspace } from '../src/types';
import { until } from './test-helpers';

const startRefusingRelay = async (answer?: (attempt: number) => number) => {
  const relay = { status: 401, attempts: 0 };
  const server = http.createServer();
  server.on('upgrade', (_req, socket) => {
    relay.attempts += 1;
    const status = answer ? answer(relay.attempts) : relay.status;
    socket.end(`HTTP/1.1 ${status} Nope\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const transport = new ConstructiveTunnelTransport({
    relayUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    databaseId: 'db',
    machineId: 'm',
    enrollmentToken: 'enroll',
    daemonBaseUrl: 'http://127.0.0.1:1',
    daemonToken: 'd',
    getFacts: () => ({}) as never,
    reconnectInitialMs: 10,
    reconnectMaxMs: 20,
  });
  const close = async () => {
    await transport.stop();
    await new Promise((resolve) => server.close(resolve));
  };
  return { relay, transport, close };
};

describe('tunnel reconnect', () => {
  it('revokes only when the enrollment token is refused twice', async () => {
    const { relay, transport, close } = await startRefusingRelay();
    transport.start();
    await until(async () => transport.status === 'revoked');
    expect(relay.attempts).toBe(2);
    await close();
  });

  it('counts only consecutive refusals toward revocation', async () => {
    const { relay, transport, close } = await startRefusingRelay((attempt) => (attempt % 2 ? 401 : 503));
    transport.start();
    await until(async () => relay.attempts >= 6);
    expect(transport.status).not.toBe('revoked');
    await close();
  });

  it.each([502, 503])('keeps dialing through HTTP %i', async (status) => {
    const { relay, transport, close } = await startRefusingRelay();
    relay.status = status;
    transport.start();
    await until(async () => relay.attempts >= 5);
    expect(transport.status).not.toBe('revoked');
    await close();
  });
});

it('moves a corrupt state file aside instead of overwriting it', async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-state-'));
  fs.writeFileSync(path.join(stateDir, 'host-state.json'), '{"chats": [');
  const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

  const engine = new HostEngine({ stateDir, harness: createScriptedHarness() });

  const kept = fs.readdirSync(stateDir).filter((f) => f.startsWith('host-state.json.corrupt-'));
  expect(kept).toHaveLength(1);
  expect(fs.readFileSync(path.join(stateDir, kept[0]), 'utf8')).toBe('{"chats": [');
  expect(logged).toHaveBeenCalledWith(expect.stringContaining('cannot load'));
  logged.mockRestore();
  await engine.dispose();
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe('host turn recovery', () => {
  let stateDir: string;
  let engines: HostEngine[];

  beforeEach(() => {
    stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-recovery-'));
    engines = [];
  });

  afterEach(async () => {
    for (const engine of engines) await engine.dispose();
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  const start = (
    handler: ScriptedTurnHandler,
    options: Partial<ConstructorParameters<typeof HostEngine>[0]> = {},
  ) => {
    const engine = new HostEngine({
      stateDir,
      initialWorkspaces: [{ id: 'ws', cwd: stateDir }],
      harness: createScriptedHarness(handler),
      ...options,
    });
    engines.push(engine);
    return engine;
  };

  const ended = (engine: HostEngine, chatId: string, turnId: string) =>
    until(async () => engine.events.forChat(chatId).find(({ payload }) =>
      payload.kind === 'turn_end' && payload.turnId === turnId,
    ));

  it('resumes the same turn with its attachment and steer, then runs queued prompts in order', async () => {
    const retry = { initialMs: 60_000, maxMs: 60_000 };
    const mirrorSnapshots: HostChatSnapshot[] = [];
    let attempted = false;
    const original = start(async ({ callbacks }) => {
      callbacks.onTextDelta('Working');
      attempted = true;
      throw Object.assign(new Error('socket closed'), { code: 'ECONNRESET' });
    }, { turnRetry: retry });
    const chat = await original.createChat({ workspaceId: 'ws' });
    const first = await original.prompt(chat.id, {
      text: 'Inspect this image',
      images: [{ name: 'image.png', mimeType: 'image/png', base64: 'aGVsbG8=' }],
    });
    const second = await original.prompt(chat.id, { text: 'Summarize the result' });
    await until(async () => attempted);
    expect(await original.steer(chat.id, 'Keep it brief')).toEqual({ steered: true });
    await original.dispose();
    engines.shift();

    const seen: Array<Pick<Parameters<ScriptedTurnHandler>[0], 'turnId' | 'prompt' | 'images'>> = [];
    const restored = start(async ({ turnId, prompt, images }) => {
      seen.push({ turnId, prompt, images });
      return { finalText: 'Done' };
    }, { mirror: { async onSnapshotChanged(snapshot) { mirrorSnapshots.push(snapshot); } } });
    await ended(restored, chat.id, second.turnId);

    expect(seen).toEqual([
      {
        turnId: first.turnId,
        prompt: expect.stringMatching(/Continue from where you left off[\s\S]*Inspect this image\n\nKeep it brief$/),
        images: [{ data: 'aGVsbG8=', mimeType: 'image/png' }],
      },
      { turnId: second.turnId, prompt: 'Summarize the result', images: undefined },
    ]);
    const snapshot = await restored.getChatSnapshot(chat.id);
    const userMessages = snapshot?.messages.filter((message) => message.role === 'user');
    expect(userMessages?.map((message) => message.text)).toEqual([
      'Inspect this image', 'Keep it brief', 'Summarize the result',
    ]);
    expect(userMessages?.[0].attachments).toEqual([{ name: 'image.png', mimeType: 'image/png', size: 5 }]);
    expect(restored.events.forChat(chat.id).filter(({ payload }) =>
      payload.kind === 'user_message' && payload.turnId === first.turnId,
    )).toHaveLength(1);
    expect(mirrorSnapshots.at(-1)?.messages).toEqual(snapshot?.messages);
    expect(JSON.parse(fs.readFileSync(path.join(stateDir, 'host-state.json'), 'utf8'))
      .chats[0].pendingTurns).toBeUndefined();
  });

  it('checkpoints completion before publishing the assistant message', async () => {
    const engine = start(async () => ({ finalText: 'Done' }));
    const chat = await engine.createChat({ workspaceId: 'ws' });
    let checkpoint: string | undefined;
    const unsubscribe = engine.events.subscribe(({ payload }) => {
      if (payload.kind === 'assistant_message' && payload.chatId === chat.id) {
        checkpoint = fs.readFileSync(path.join(stateDir, 'host-state.json'), 'utf8');
      }
    });
    const { turnId } = await engine.prompt(chat.id, { text: 'Finish this turn' });
    await ended(engine, chat.id, turnId);
    unsubscribe();

    const savedChat = JSON.parse(checkpoint ?? 'null')?.chats[0];
    expect(savedChat?.messages).toContainEqual(expect.objectContaining({
      role: 'assistant', text: 'Done',
    }));
    expect(savedChat?.pendingTurns).toBeUndefined();
  });

  it('settles a tool left running in the checkpoint as aborted, even if the retry reuses its ID', async () => {
    let started = false;
    const tool = { id: 'tool-1', name: 'inspect', input: {} };
    const original = start(async ({ callbacks, signal }) => {
      callbacks.onToolStart(tool);
      started = true;
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      return { finalText: '' };
    });
    const chat = await original.createChat({ workspaceId: 'ws' });
    const { turnId } = await original.prompt(chat.id, { text: 'Inspect the workspace' });
    await until(async () => started);
    const crashedState = path.join(stateDir, 'crashed');
    fs.mkdirSync(crashedState);
    for (const file of ['host-state.json', 'events.jsonl']) {
      fs.copyFileSync(path.join(stateDir, file), path.join(crashedState, file));
    }

    const restored = start(async ({ callbacks }) => {
      callbacks.onToolStart(tool);
      callbacks.onToolEnd({ id: tool.id, output: 'ok' });
      return { finalText: 'Done' };
    }, { stateDir: crashedState });
    await ended(restored, chat.id, turnId);
    const snapshot = await restored.getChatSnapshot(chat.id);
    expect(snapshot?.tools).toEqual([
      expect.objectContaining({ id: tool.id, turnId, status: 'aborted', isError: true, endedAt: expect.any(Number) }),
      expect.objectContaining({ turnId, status: 'ok', output: 'ok' }),
    ]);
    expect(snapshot?.tools[1].id).not.toBe(tool.id);
    expect(restored.events.forChat(chat.id).map(({ payload }) => payload)).toContainEqual(
      expect.objectContaining({ kind: 'tool_result', toolCallId: tool.id, aborted: true, isError: true }),
    );
  });

  it('retries a transient failure and includes steering received during backoff', async () => {
    const prompts: string[] = [];
    const engine = start(async ({ prompt }) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        throw new Error('connection lost', { cause: Object.assign(new Error(), { code: 'EPIPE' }) });
      }
      return { finalText: 'Done' };
    }, { turnRetry: { initialMs: 100, maxMs: 100 } });
    const chat = await engine.createChat({ workspaceId: 'ws' });
    const { turnId } = await engine.prompt(chat.id, { text: 'Make a list' });
    await until(async () => prompts.length === 1);
    expect(await engine.steer(chat.id, 'Use bullets')).toEqual({ steered: true });
    await ended(engine, chat.id, turnId);
    expect(prompts).toEqual(['Make a list', 'Make a list\n\nUse bullets']);
  });

  it.each([
    ['world', 'world!'],
    ['', 'world!'],
    ['world!', ''],
  ])('preserves text streamed before retry when the next attempt streams %j and returns %j',
    async (delta, finalText) => {
      let attempts = 0;
      const engine = start(async ({ callbacks }) => {
        if (++attempts === 1) {
          callbacks.onTextDelta('Hello ');
          throw new Error('ECONNRESET');
        }
        if (delta) callbacks.onTextDelta(delta);
        return { finalText };
      }, { turnRetry: { initialMs: 1, maxMs: 1 } });
      const chat = await engine.createChat({ workspaceId: 'ws' });
      const { turnId } = await engine.prompt(chat.id, { text: 'Say hello' });
      await ended(engine, chat.id, turnId);

      expect(attempts).toBe(2);
      expect((await engine.getChatSnapshot(chat.id))?.messages.filter(({ role }) => role === 'assistant'))
        .toEqual([expect.objectContaining({ text: 'Hello world!' })]);
    },
  );

  it('interrupts a long retry wait immediately without attempting the turn again', async () => {
    const handler = jest.fn(async () => { throw new Error('ECONNRESET'); });
    const engine = start(handler, { turnRetry: { initialMs: 60_000 } });
    const chat = await engine.createChat({ workspaceId: 'ws' });
    const { turnId } = await engine.prompt(chat.id, { text: 'Continue' });
    await until(async () => handler.mock.calls.length === 1);
    expect(await engine.interrupt(chat.id)).toEqual({ stopped: true });
    expect((await ended(engine, chat.id, turnId)).payload).toMatchObject({ interrupted: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each(['API Error: 401 authentication_error (timed out)', 'Invalid response format'])(
    'ends a turn without retrying on %s',
    async (message) => {
      const handler = jest.fn(async () => { throw new Error(message); });
      const engine = start(handler);
      const chat = await engine.createChat({ workspaceId: 'ws' });
      const { turnId } = await engine.prompt(chat.id, { text: 'Continue' });
      expect((await ended(engine, chat.id, turnId)).payload).toMatchObject({ ok: false, error: message });
      expect(handler).toHaveBeenCalledTimes(1);
    },
  );
});

describe('sync mirror retry', () => {
  const workspace = { id: 'ws', name: 'repo', cwd: '/tmp' } as HostWorkspace;
  const snapshot = {
    chat: { id: 'c1', createdAt: 1, updatedAt: 1 },
    messages: [{ id: 'u1', role: 'user', text: 'hi', at: 2 }],
    tools: [],
    pendingApprovals: [],
  } as unknown as HostChatSnapshot;

  it('retries a failed batch without waiting for another chat change', async () => {
    let failures = 3;
    const batches: number[] = [];
    const mirror = createRunLogSyncMirror({
      store: {
        append: async (_runId, entries) => {
          if (failures-- > 0) throw Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' });
          batches.push(entries.length);
          return [];
        },
      },
      retryInitialMs: 5,
      retryMaxMs: 10,
    });

    await mirror.onSnapshotChanged(snapshot, workspace);
    await until(async () => batches.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(batches).toEqual([2]);
  });

  it('retries a status update that failed after its batch was written', async () => {
    const statuses: string[] = [];
    let failures = 1;
    const mirror = createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async () => {},
        listEvents: async () => [],
        updateRun: async (_id: string, patch: { status?: string }) => {
          if (!patch.status) return;
          if (failures-- > 0) throw new Error('ECONNRESET');
          statuses.push(patch.status);
        },
      } as never,
      retryInitialMs: 5,
    });

    await mirror.onSnapshotChanged(snapshot, workspace);
    await until(async () => statuses.length > 0);
    expect(statuses).toEqual(['idle']);
  });

  const gqlMirror = (updateStatus: (status: string) => Promise<void>) =>
    createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async () => {},
        listEvents: async () => [],
        updateRun: async (_id: string, patch: { status?: string }) => {
          if (patch.status) await updateStatus(patch.status);
        },
      } as never,
      retryInitialMs: 2,
      retryMaxMs: 2,
    });
  const running = { ...snapshot, activeTurnId: 't1' } as HostChatSnapshot;
  const finished = {
    ...snapshot,
    messages: [...snapshot.messages, { id: 'a1', role: 'assistant', text: 'done', at: 3 }],
  } as HostChatSnapshot;

  it('mirrors approval waiting details and resumes without a new transcript entry', async () => {
    const updateRun = jest.fn(async () => {});
    const mirror = createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async () => {},
        listEvents: async () => [],
        updateRun,
      } as never,
    });
    await mirror.onSnapshotChanged({
      ...running,
      pendingApprovals: [{ id: 'approval-1', chatId: running.chat.id, tool: 'tool',
        title: 'Approve tool', message: 'Approve this tool call', createdAt: 1 }],
    }, workspace);
    expect(updateRun).toHaveBeenLastCalledWith('run-1', {
      status: 'waiting', statusReason: 'approval', statusNote: 'Waiting for tool approval',
    });
    await mirror.onSnapshotChanged(running, workspace);
    expect(updateRun).toHaveBeenLastCalledWith('run-1', { status: 'running' });
  });

  it('does not let a retry of a running snapshot overwrite the queued completion', async () => {
    const statuses: string[] = [];
    let calls = 0;
    let idleFailed = false;
    const mirror = gqlMirror(async (status) => {
      calls += 1;
      if (calls === 1) throw new Error('ECONNRESET');
      if (status === 'idle' && !idleFailed) {
        idleFailed = true;
        throw new Error('ECONNRESET');
      }
      // Hold the chat's queue long enough for the retry timer to fire behind it.
      await new Promise((resolve) => setTimeout(resolve, 30));
      statuses.push(status);
    });

    await mirror.onSnapshotChanged(running, workspace);
    const second = mirror.onSnapshotChanged(running, workspace);
    const done = mirror.onSnapshotChanged(finished, workspace);
    await Promise.all([second, done]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await mirror.flush();

    expect(statuses[statuses.length - 1]).toBe('idle');
  });

  it('writes the completion when a running write was applied but its response lost', async () => {
    let server = '';
    let lose = false;
    const mirror = gqlMirror(async (status) => {
      server = status;
      if (lose) {
        lose = false;
        throw new Error('ECONNRESET');
      }
    });

    await mirror.onSnapshotChanged(snapshot, workspace);
    lose = true;
    const more = {
      ...running,
      messages: [...snapshot.messages, { id: 'u2', role: 'user', text: 'again', at: 4 }],
    } as HostChatSnapshot;
    void mirror.onSnapshotChanged(more, workspace);
    await mirror.onSnapshotChanged({ ...more, activeTurnId: undefined }, workspace);
    await mirror.flush();

    expect(server).toBe('idle');
  });

  it('does not let a retry overtake snapshots queued behind it', async () => {
    const statuses: string[] = [];
    const events: string[] = [];
    let calls = 0;
    let release: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const mirror = createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async (event: unknown) => {
          events.push(JSON.stringify(event));
        },
        listEvents: async () => [],
        updateRun: async (_id: string, patch: { status?: string }) => {
          if (!patch.status) return;
          calls += 1;
          if (calls === 1) throw new Error('ECONNRESET');
          if (calls === 2) await held;
          statuses.push(patch.status);
        },
      } as never,
      retryInitialMs: 2,
      retryMaxMs: 2,
    });
    const approval = {
      ...running,
      pendingApprovals: [{ id: 'p1', toolName: 'bash', input: {}, createdAt: 2 }],
    } as unknown as HostChatSnapshot;

    await mirror.onSnapshotChanged(running, workspace);
    void mirror.onSnapshotChanged(running, workspace);
    // The timer fires while that write is held, so the retry queues ahead of these.
    await new Promise((resolve) => setTimeout(resolve, 30));
    void mirror.onSnapshotChanged(approval, workspace);
    const done = mirror.onSnapshotChanged(finished, workspace);
    release();
    await done;
    await mirror.flush();

    expect(statuses).toEqual(['running', 'waiting', 'idle']);
    const asked = events.findIndex((event) => event.includes('p1'));
    const answered = events.findIndex((event) => event.includes('"done"'));
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(answered).toBeGreaterThan(asked);
  });
});

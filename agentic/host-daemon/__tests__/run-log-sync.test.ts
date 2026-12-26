import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { reassembleRunLog } from '@agentic-kit/run-log';

import { runCli, saveHeadlessConfig } from '../src/cli';
import { createScriptedHarness, type ScriptedTurnHandler } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { createRunLogSync } from '../src/run-log-sync';
import type { HostWorkspace } from '../src/types';
import { type Entry, type RunLogPlatform, startRunLogPlatform } from './run-log-platform';
import { startRelay, until } from './test-helpers';

const HOUR = 60 * 60_000;

let dir: string;
let platform: RunLogPlatform;
let stops: Array<() => Promise<void>>;

const echo: ScriptedTurnHandler = async ({ prompt, callbacks }) => {
  callbacks.onToolStart({ id: `call ${prompt}`, name: 'bash', input: { command: prompt } });
  callbacks.onToolEnd({ id: `call ${prompt}`, output: `output of ${prompt}` });
  return { finalText: `done with ${prompt}` };
};

/** A host on the same folder as the one before it. */
function start(turn: ScriptedTurnHandler = echo) {
  const stateDir = path.join(dir, 'state');
  const logged: string[] = [];
  const sync = createRunLogSync({
    apiUrl: platform.url,
    machineId: platform.machine.id,
    secret: platform.machine.secret,
    stateDir,
    interrupt: (chatId) => engine.interrupt(chatId),
    log: (message) => logged.push(message),
    retryInitialMs: 5,
    retryMaxMs: 10,
  });
  const engine = new HostEngine({
    stateDir,
    harness: createScriptedHarness(turn),
    mirror: sync,
    initialWorkspaces: [{ id: 'ws', cwd: dir }],
  });
  const settled = (chatId: string) =>
    until(async () => (await engine.getChatSnapshot(chatId))?.activeTurnId === null);
  const host = {
    engine,
    sync,
    logged,
    settled,
    chat: async (id = platform.addThread(), contentSync = true) =>
      (await engine.createChat({ workspaceId: 'ws', id, contentSync })).id,
    /** A whole turn, and what it leaves for the platform. */
    say: async (chatId: string, text: string) => {
      await engine.prompt(chatId, { text });
      await settled(chatId);
      await sync.flush();
    },
    stop: async () => {
      await engine.dispose();
      await sync.close(1_000);
    },
  };
  stops.push(host.stop);
  return host;
}

/** What an entry says, short enough to compare a whole log. */
const gist = ({ type, customType, message }: Entry): string => {
  if (type !== 'message') return customType ?? type;
  // Thinking comes before it.
  const last = message.content.at(-1);
  return `${message.role} ${last.type === 'toolCall' ? last.id : last.text}`;
};
const turnOf = (text: string) => [
  `user ${text}`,
  `assistant call ${text}`,
  `toolResult output of ${text}`,
  `assistant done with ${text}`,
];

/** The log with the pieces of long entries put together. */
const wholeEntries = (): Entry[] =>
  reassembleRunLog(
    platform.events.map(({ entry, recordedAt }, i) => ({
      ...{ runId: 'run', seq: i + 1, entry, recordedAt },
      ...{ transcriptFormat: 'pi', transcriptVersion: 3 },
    })) as never,
  ).map(({ entry }) => entry);

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-log-sync-'));
  platform = await startRunLogPlatform();
  stops = [];
});

afterEach(async () => {
  platform.fault = () => undefined;
  for (const stop of stops) await stop();
  await platform.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('writes a chat into one run, each entry once and under the one before it', async () => {
  const { say, chat, sync } = start();
  const id = await chat();
  await say(id, 'one');
  await say(id, 'two');

  const entries = platform.entriesOf(id);
  expect(entries.map(gist)).toEqual(['session', ...turnOf('one'), ...turnOf('two')]);
  expect(entries[0]).toMatchObject({ id, cwd: dir, version: 3 });
  expect(entries.slice(1).map(({ parentId }) => parentId)).toEqual([
    null,
    ...entries.slice(1, -1).map((entry) => entry.id),
  ]);
  expect(platform.runs).toMatchObject([{ threadId: id, status: 'idle' }]);
  expect(platform.callsOf('OpenTask')).toHaveLength(1);

  const calls = platform.calls.length;
  await sync.flush();
  expect(platform.calls).toHaveLength(calls);
});

it('puts a prompt that waited for the turn before it after the answer of that turn', async () => {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const host = start(async (turn) => {
    if (turn.prompt === 'first') await finished;
    const answer = await echo(turn);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return answer;
  });
  const id = await host.chat();
  await host.engine.prompt(id, { text: 'first' });
  await host.engine.prompt(id, { text: 'second' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  finish();
  await until(async () => (await host.engine.getChatSnapshot(id))!.messages.length === 4);
  await host.settled(id);
  await host.sync.flush();

  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('first'), ...turnOf('second')]);
});

it('opens the run when the turn begins, and nothing for a chat without one', async () => {
  let end = () => {};
  const { engine, chat, settled, sync } = start(async () => {
    await new Promise<void>((resolve) => (end = resolve));
    return { finalText: 'done' };
  });
  const id = await chat();
  await sync.flush();
  expect(platform.calls).toHaveLength(0);

  await engine.prompt(id, { text: 'one' });
  await until(async () => platform.entriesOf(id).length === 2);
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', 'user one']);
  expect(platform.runs[0].status).toBe('running');
  end();
  await settled(id);
  await until(async () => platform.runs[0].status === 'idle');
});

it('sends after a restart what was said while the platform was down', async () => {
  const first = start();
  const id = await first.chat();
  platform.fault = () => 'down';
  await first.say(id, 'one');
  await first.stop();
  expect(platform.events).toHaveLength(0);
  expect(first.logged.filter((line) => line.includes('is tried again'))).toHaveLength(1);

  platform.fault = () => undefined;
  const second = start();
  await until(async () => platform.runs[0]?.status === 'idle');
  await second.say(id, 'two');
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('one'), ...turnOf('two')]);
  expect(platform.runs).toHaveLength(1);

  const state = path.join(dir, 'state');
  const { mode } = fs.statSync(path.join(state, 'run-log.json'));
  expect(mode & 0o777).toBe(0o600);
  const kept = fs.readFileSync(path.join(state, 'run-log.json'), 'utf8');
  for (const { input } of platform.callsOf('Append')) expect(kept).not.toContain(input.token);
  expect(kept).not.toContain(platform.machine.secret);
  expect(kept).not.toContain('output of');
});

it.each([
  ['answers are lost', 'lost'],
  ['the platform has an error inside', 'INTERNAL_SERVER_ERROR'],
])('writes everything once when %s', async (_when, fault) => {
  const seen = new Set<string>();
  platform.fault = ({ verb, body }) => {
    const what = verb.endsWith('OpenTask') ? verb : body;
    if (seen.has(what)) return undefined;
    seen.add(what);
    return fault;
  };
  const { chat, say } = start();
  const id = await chat();
  await say(id, 'one');
  await until(async () => platform.runs[0]?.status === 'idle' && platform.events.length === 5);
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('one')]);
  expect(platform.runs).toHaveLength(1);
});

it('never sends what was said while the content sync was off', async () => {
  const first = start();
  const id = await first.chat();
  await first.say(id, 'one');
  await first.engine.setChatContentSync(id, false);
  await first.say(id, 'marker two');
  expect(platform.sessions[0].contentSync).toBe(false);
  expect(platform.runs[0].status).toBe('idle');
  await first.stop();

  const second = start();
  await second.say(id, 'marker three');
  await second.engine.setChatContentSync(id, true);
  await second.say(id, 'four');

  expect(platform.calls.map(({ body }) => body).join()).not.toContain('marker');
  const entries = platform.entriesOf(id);
  expect(entries.map(gist)).toEqual(['session', ...turnOf('one'), ...turnOf('four')]);
  expect(entries[5].parentId).toBe(entries[4].id);
  expect(platform.runs).toHaveLength(1);
});

it('renews a token that has expired', async () => {
  const { chat, say } = start();
  const id = await chat();
  await say(id, 'one');
  platform.sessions[0].expiresAt = 0;
  await say(id, 'two');
  expect(platform.entriesOf(id)).toHaveLength(9);
  expect(platform.callsOf('OpenTask')).toHaveLength(2);
});

it('stops the turn of a run that was ended on the platform, and begins a new run with the next', async () => {
  let steps = 0;
  const { engine, chat, say, settled, sync } = start(async ({ prompt, callbacks, signal }) => {
    if (prompt === 'two') return { finalText: 'done with two' };
    for (; !signal.aborted; steps++) {
      callbacks.onToolStart({ id: `call ${steps}`, name: 'bash', input: {} });
      callbacks.onToolEnd({ id: `call ${steps}`, output: '' });
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return { finalText: '' };
  });
  const id = await chat();
  await engine.prompt(id, { text: 'one' });
  await until(async () => platform.entriesOf(id).length > 3);
  platform.runs[0].status = 'cancelled';
  await settled(id);
  await sync.flush();
  expect(platform.runs).toMatchObject([{ status: 'cancelled' }]);
  expect(platform.sessions).toMatchObject([{ state: 'exited' }]);

  const { length } = platform.events;
  await say(id, 'two');
  expect(platform.runs).toMatchObject([{ status: 'cancelled' }, { status: 'idle' }]);
  const later = platform.events.slice(length);
  expect(new Set(later.map(({ runId }) => runId))).toEqual(new Set([platform.runs[1].id]));
  expect(gist(later[0].entry)).toBe('session');
  expect(gist(later.at(-1)!.entry)).toBe('assistant done with two');
});

it('does not stop a turn because the run before it was ended', async () => {
  const { chat, say } = start();
  const id = await chat();
  await say(id, 'one');
  platform.runs[0].status = 'cancelled';
  await say(id, 'two');
  expect(platform.entriesOf(id).map(gist)).toEqual([
    'session',
    ...turnOf('one'),
    'session',
    ...turnOf('two'),
  ]);
  expect(platform.sessions).toMatchObject([{ state: 'exited' }, { state: 'running' }]);
});

it('lets a chat the platform does not know rest until its next turn', async () => {
  const { chat, say, sync } = start();
  const id = await chat('11111111-1111-4111-8111-111111111111');
  await say(id, 'one');
  await sync.flush();
  expect(platform.calls).toHaveLength(1);
  platform.threads.add(id);
  await say(id, 'two');
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('one'), ...turnOf('two')]);
});

it('keeps every call within what the platform takes', async () => {
  const output = Array.from({ length: 20_000 }, (_, i) => `line ${i} "ü"`).join('\n');
  const { chat, engine, settled, sync } = start(async ({ callbacks }) => {
    for (let i = 0; i < 300; i++) {
      callbacks.onToolStart({ id: `${i}`, name: 'bash', input: {} });
      callbacks.onToolEnd({ id: `${i}`, output: i === 290 ? output : 'ok' });
    }
    return { finalText: 'done' };
  });
  const id = await chat();
  await engine.prompt(id, { text: 'one' });
  await settled(id);
  await until(async () => platform.runs[0]?.status === 'idle');
  await sync.flush();

  const batches = platform.callsOf('Append');
  expect(Math.max(...batches.map(({ input }) => input.events.length))).toBeLessThanOrEqual(200);
  expect(Math.max(...batches.map(({ body }) => Buffer.byteLength(body)))).toBeLessThan(100 * 1024);
  const whole = wholeEntries();
  expect(whole).toHaveLength(1 + 1 + 600 + 1);
  expect(whole.slice(2).every((entry, i) => entry.parentId === whole[i + 1].id)).toBe(true);
  const result = whole.find(({ message }) => message?.toolCallId === '290' && message.role === 'toolResult');
  expect(result!.message.content[0].text).toBe(output);
});

it('takes out what the platform cannot store', async () => {
  const { chat, say } = start(async ({ prompt, callbacks }) => {
    callbacks.onToolStart({ id: 'call', name: 'x', input: { [prompt]: prompt } });
    callbacks.onToolEnd({ id: 'call', output: 'ok' });
    return { finalText: '\\u0000 and \\\\ud800 are text' };
  });
  const id = await chat();
  await say(id, 'a\0\0b\ud800c \u{1f600}');
  const entries = platform.entriesOf(id);
  const [, prompt, call] = entries;
  const clean = 'a\ufffd\ufffdb\ufffdc \u{1f600}';
  expect(gist(prompt)).toBe(`user ${clean}`);
  expect(call.message.content[0].arguments).toEqual({ [clean]: clean });
  expect(gist(entries.at(-1)!)).toBe('assistant \\u0000 and \\\\ud800 are text');
});

it.each(['ENTRY_NOT_ALLOWED', 'INTERNAL_SERVER_ERROR'])(
  'leaves out the one entry the platform answers with %s, and goes on',
  async (code) => {
    const { chat, say, sync, logged } = start(async ({ prompt, callbacks }) => {
      for (const id of ['a', 'b', 'c']) {
        callbacks.onToolStart({ id: `${id} ${prompt}`, name: 'bash', input: {} });
        await new Promise((resolve) => setTimeout(resolve, 3));
        const output = `${id} of ${prompt}`;
        callbacks.onToolEnd({ id: `${id} ${prompt}`, output: id === 'c' ? output.repeat(30_000) : output });
        await new Promise((resolve) => setTimeout(resolve, 3));
      }
      return { finalText: `done with ${prompt}` };
    });
    // One that fits in one call, and one that does not.
    platform.fault = ({ body }) =>
      body.includes('"b of one') || body.includes('c of one'.repeat(9)) ? code : undefined;
    const id = await chat();
    await say(id, 'one');
    await until(async () => platform.entriesOf(id).some((entry) => gist(entry) === 'assistant done with one'));
    await say(id, 'two');

    const whole = platform.entriesOf(id).filter(({ customType }) => !customType);
    expect(whole.map(gist)).toEqual([
      'session',
      'user one',
      'assistant a one',
      'toolResult a of one',
      'assistant b one',
      'assistant c one',
      'assistant done with one',
      'user two',
      'assistant a two',
      'toolResult a of two',
      'assistant b two',
      'toolResult b of two',
      'assistant c two',
      'assistant done with two',
    ]);
    expect(logged.filter((line) => line.includes('it is left out'))).toHaveLength(2);
    const { length } = platform.calls;
    await sync.flush();
    expect(platform.calls).toHaveLength(length);
  },
);

it('leaves out nothing while the platform takes no entry at all', async () => {
  let end = () => {};
  const { chat, engine, say } = start(async (turn) => {
    if (turn.prompt === 'two') await new Promise<void>((resolve) => (end = resolve));
    return echo(turn);
  });
  const id = await chat();
  await say(id, 'one');
  platform.fault = ({ verb }) => (verb.endsWith('Append') ? 'INTERNAL_SERVER_ERROR' : undefined);
  await engine.prompt(id, { text: 'two' });
  // What state the chat is in does not wait for them.
  await until(async () => platform.runs[0].status === 'running');
  await until(async () => platform.callsOf('Append').length > 50);
  end();
  platform.fault = () => undefined;
  await until(async () => platform.entriesOf(id).length === 9);
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('one'), ...turnOf('two')]);
});

it('holds on to no chat while the platform does not answer', async () => {
  const { chat, engine, settled, sync } = start();
  const id = await chat();
  platform.fault = () => 'silent';
  await engine.prompt(id, { text: 'one' });
  await settled(id);
  const snapshot = (await engine.getChatSnapshot(id))!;
  const waits = sync.onSnapshotChanged(snapshot, { id: 'ws', cwd: dir } as HostWorkspace).then(() => 'ended');
  expect(await Promise.race([waits, new Promise((resolve) => setTimeout(resolve, 50))])).toBe('ended');
});

it('sends a long entry whole when the host was killed in the middle of it', async () => {
  const state = path.join(dir, 'state');
  const output = Array.from({ length: 20_000 }, (_, i) => `line ${i}`).join('\n');
  let end = () => {};
  const first = start(async ({ callbacks }) => {
    callbacks.onToolStart({ id: 'still running', name: 'bash', input: {} });
    callbacks.onToolStart({ id: 'long', name: 'bash', input: {} });
    callbacks.onToolEnd({ id: 'long', output });
    await new Promise<void>((resolve) => (end = resolve));
    return { finalText: '' };
  });
  const id = await first.chat();
  // Only the call with the first piece still arrives.
  const isCut = () => platform.calls.slice(0, -1).some(({ body }) => body.includes('"index":0,'));
  platform.fault = () => (isCut() ? 'down' : undefined);
  await first.engine.prompt(id, { text: 'one' });
  await until(async () => isCut());
  fs.cpSync(state, `${state}.killed`, { recursive: true });
  end();
  await first.stop();
  fs.rmSync(state, { recursive: true });
  fs.renameSync(`${state}.killed`, state);

  platform.fault = () => undefined;
  const second = start();
  await second.settled(id);
  await second.sync.flush();
  const result = wholeEntries().find(({ message }) => message?.toolCallId === 'long' && message.role === 'toolResult');
  expect(result!.message.content[0].text).toBe(output);
});

it('keeps apart two calls of a tool with the same id', async () => {
  const { chat, say } = start(async ({ prompt, callbacks }) => {
    callbacks.onToolStart({ id: 'tool_1', name: 'bash', input: {} });
    callbacks.onToolEnd({ id: 'tool_1', output: `output of ${prompt}` });
    return { finalText: `done with ${prompt}` };
  });
  const id = await chat();
  await say(id, 'one');
  await say(id, 'two');
  expect(platform.entriesOf(id).map(gist)).toEqual([
    'session',
    ...turnOf('one').map((line) => line.replace('call one', 'tool_1')),
    ...turnOf('two').map((line) => line.replace('call two', 'tool_1')),
  ]);
});

it('ends the run of a deleted chat, also when the platform is down at that moment', async () => {
  const first = start();
  const [one, two] = [await first.chat(), await first.chat()];
  await first.say(one, 'one');
  await first.say(two, 'two');
  await first.engine.deleteChat(one);
  await first.sync.flush();
  expect(platform.runs).toMatchObject([{ status: 'succeeded' }, { status: 'idle' }]);

  platform.fault = () => 'down';
  await first.engine.deleteChat(two);
  await first.stop();
  platform.fault = () => undefined;
  start();
  await until(async () => platform.runs[1].status === 'succeeded');
  expect(platform.sessions.map(({ state }) => state)).toEqual(['exited', 'exited']);
  await until(async () => fs.readFileSync(path.join(dir, 'state', 'run-log.json'), 'utf8') === '{}');
});

it('ends the run of a deleted chat whose beginning was never confirmed', async () => {
  const first = start();
  const id = await first.chat();
  platform.fault = () => (platform.calls.length === 1 ? 'lost' : 'down');
  await first.say(id, 'one');
  await first.engine.deleteChat(id);
  await first.stop();
  expect(platform.runs).toMatchObject([{ status: 'running' }]);
  platform.fault = () => undefined;
  start();
  await until(async () => platform.runs[0].status === 'succeeded');
});

it('ends the run of a deleted private chat without switching its content on', async () => {
  const first = start();
  const id = await first.chat(undefined, false);
  await first.say(id, 'one');
  platform.fault = () => 'down';
  await first.engine.deleteChat(id);
  await first.stop();
  platform.fault = () => undefined;
  start();
  await until(async () => platform.runs[0].status === 'succeeded');
  expect(platform.sessions).toMatchObject([{ state: 'exited', contentSync: false }]);
});

it('begins a new run for a chat that was deleted on the platform and made again', async () => {
  const { chat, say, engine } = start();
  const id = await chat();
  await say(id, 'one');
  platform.deleteThread(id);
  platform.threads.add(id);
  await say(id, 'two');
  expect((await engine.getChatSnapshot(id))!.messages.at(-1)!.text).toBe('done with two');
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('two')]);

  platform.deleteThread(id);
  await say(id, 'three');
  platform.threads.add(id);
  await say(id, 'four');
  expect(platform.entriesOf(id).map(gist)).toEqual(['session', ...turnOf('three'), ...turnOf('four')]);
  expect(platform.runs).toMatchObject([{ status: 'idle' }]);
});

it('ends a run that was idle for a day', async () => {
  const { chat, say, sync } = start();
  const id = await chat();
  await say(id, 'one');
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 23 * HOUR);
  await sync.flush();
  expect(platform.runs).toMatchObject([{ status: 'idle' }]);
  clock.mockReturnValue(now + 25 * HOUR);
  await sync.flush();
  clock.mockRestore();
  expect(platform.runs).toMatchObject([{ status: 'succeeded' }]);
  await say(id, 'two');
  expect(platform.runs).toMatchObject([{ status: 'succeeded' }, { status: 'idle' }]);
});

it('leaves the platform alone while the machine is refused, until the relay takes it again', async () => {
  const { chat, say, sync, logged } = start();
  const [one, two] = [await chat(), await chat()];
  platform.machine.isRevoked = true;
  await say(one, 'one');
  await say(two, 'two');
  await say(one, 'three');
  expect(platform.calls).toHaveLength(1);
  expect(logged).toHaveLength(1);

  platform.machine.isRevoked = false;
  sync.resume();
  await until(async () => platform.runs.length === 2 && platform.runs.every(({ status }) => status === 'idle'));
  expect(platform.entriesOf(one).map(gist)).toEqual(['session', ...turnOf('one'), ...turnOf('three')]);
  expect(platform.entriesOf(two)).toHaveLength(5);
});

it('does not hold up a host that stops', async () => {
  const { chat, engine, settled, sync } = start();
  const id = await chat();
  platform.fault = () => 'silent';
  await engine.prompt(id, { text: 'one' });
  await settled(id);
  const before = Date.now();
  await sync.close(50);
  expect(Date.now() - before).toBeLessThan(1_000);
});

it('is what the CLI does for a chat the owner makes', async () => {
  for (const level of ['log', 'warn'] as const) jest.spyOn(console, level).mockImplementation(() => {});
  const relay = await startRelay();
  const { id: machineId, secret } = platform.machine;
  platform.machines = 'appMachines';
  saveHeadlessConfig(
    {
      apiUrl: platform.url,
      machines: 'appMachines',
      relayUrl: relay.url,
      databaseId: 'db',
      machineId,
      ownerId: 'owner',
      enrollmentToken: secret,
      roots: [fs.mkdtempSync(path.join(dir, 'root-'))],
    },
    dir,
  );
  const running = runCli(['start', '--scripted', '--dir', dir]);
  try {
    await until(async () => relay.facts);
    const call = async (method: string, route: string, body?: object) =>
      JSON.parse((await relay.call('owner', method, route, { body })).text);
    const [{ id: workspaceId }] = (await call('GET', '/overview')).workspaces;
    const id = platform.addThread();
    await call('POST', '/chats', { workspaceId, id });
    await call('POST', `/chats/${id}/prompt`, { text: 'hello' });
    await until(async () => platform.runs[0]?.status === 'idle');
    expect(platform.entriesOf(id).map(gist)).toEqual(['session', 'user hello', 'assistant Echo[0]: hello']);
    expect(new Set(platform.calls.map(({ verb }) => verb))).toEqual(
      new Set(['appMachinesHostOpenTask', 'appMachinesHostAppend', 'appMachinesHostSetState']),
    );
  } finally {
    process.emit('SIGTERM');
    await running;
    await relay.close();
  }
  jest.restoreAllMocks();
});

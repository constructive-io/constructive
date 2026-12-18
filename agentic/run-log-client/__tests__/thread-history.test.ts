import assert from 'node:assert/strict';

import type { PiMessage, PiSessionEntry, RunEventRecord } from '@agentic-kit/run-log';
import { MemoryRunLogStore } from '@agentic-kit/run-log';

import { readThreadLogs, threadEntries, turnInProgress } from '../src';

const T = '2026-09-26T10:00:00.000Z';

function header(id: string): PiSessionEntry {
  return { type: 'session', version: 3, id, timestamp: T };
}

function message(id: string, msg: PiMessage): PiSessionEntry {
  return { type: 'message', id, parentId: null, timestamp: T, message: msg };
}

function records(runId: string, entries: PiSessionEntry[]): RunEventRecord[] {
  return entries.map((entry, i) => ({
    runId,
    seq: i + 1,
    recordedAt: T,
    transcriptFormat: 'pi',
    transcriptVersion: 3,
    entry,
  }));
}

const ask = (text: string): PiMessage => ({ role: 'user', content: text });
const reply = (text: string): PiMessage => ({
  role: 'assistant',
  content: [{ type: 'text', text }],
  stopReason: 'stop',
});
const callTool = (): PiMessage => ({
  role: 'assistant',
  content: [{ type: 'toolCall', id: 'call_1', name: 'bash' }],
  stopReason: 'toolUse',
});
const toolResult = (): PiMessage => ({
  role: 'toolResult',
  toolCallId: 'call_1',
  toolName: 'bash',
  content: [{ type: 'text', text: 'ok' }],
});

const ids = (entries: PiSessionEntry[]) => entries.map((entry) => entry.id);

test('threadEntries drops every session header, the second one inside a run too', () => {
  const run = records('run_1', [
    header('host_1'),
    message('u1', ask('hi')),
    message('a1', reply('hello')),
    header('host_2'),
    message('u2', ask('again')),
  ]);
  assert.deepEqual(ids(threadEntries([run])), ['u1', 'a1', 'u2']);
});

test('threadEntries unions runs that re-mirror earlier entries', () => {
  const first = records('run_1', [
    header('h1'),
    message('u1', ask('hi')),
    message('a1', reply('yo')),
  ]);
  const second = records('run_2', [
    header('h2'),
    message('u1', ask('hi')),
    message('a1', reply('yo')),
    message('u2', ask('next')),
  ]);
  assert.deepEqual(ids(threadEntries([first, second])), ['u1', 'a1', 'u2']);
});

test('turnInProgress: an unanswered prompt is in progress', () => {
  assert.equal(turnInProgress([message('u1', ask('count'))]), true);
});

test('turnInProgress: a finished reply is not in progress', () => {
  assert.equal(turnInProgress([message('u1', ask('hi')), message('a1', reply('hello'))]), false);
});

test('turnInProgress: a pending tool call or an unread tool result is in progress', () => {
  const called = [message('u1', ask('run it')), message('a1', callTool())];
  assert.equal(turnInProgress(called), true);
  assert.equal(turnInProgress([...called, message('t1', toolResult())]), true);
});

test('turnInProgress: an aborted or failed reply is not in progress', () => {
  for (const stopReason of ['aborted', 'error'] as const) {
    const ended: PiMessage = { role: 'assistant', content: [], stopReason };
    assert.equal(turnInProgress([message('u1', ask('hi')), message('a1', ended)]), false);
  }
});

test('turnInProgress: custom rows after the reply do not reopen the turn', () => {
  const note: PiMessage = { role: 'custom', customType: 'approval_resolution', content: '' };
  const entries = [message('u1', ask('hi')), message('a1', reply('done')), message('c1', note)];
  assert.equal(turnInProgress(entries), false);
});

test('turnInProgress: an empty thread is idle', () => {
  assert.equal(turnInProgress([]), false);
  assert.equal(turnInProgress([header('h1')]), false);
});

test('history hands off the newest run cursor and the write time of its last prompt', async () => {
  const store = new MemoryRunLogStore();
  await store.append('first', [message('u1', ask('first'))]);
  await store.append('second', [message('u2', ask('next')), message('a2', reply('done'))]);
  const runs = [{ id: 'first' }, { id: 'second' }];
  expect(await readThreadLogs(store, [])).toEqual({ logs: [], cursor: null });
  const { logs, cursor } = await readThreadLogs(store, runs);
  expect(ids(threadEntries(logs))).toEqual(['u1', 'u2', 'a2']);
  expect(cursor).toEqual({ runId: 'second', seq: 2, turnStartedAt: Date.parse(T) });
  expect((await readThreadLogs(store, [...runs, { id: 'new' }])).cursor).toEqual({
    runId: 'new', seq: 0,
  });
});

test('history uses the client read default and supports a stricter tenant page size', async () => {
  const store = new MemoryRunLogStore();
  const runs = [{ id: 'run' }];
  await store.append('run', [message('u1', ask('first')), message('u2', ask('next'))]);
  const read = jest.spyOn(store, 'read');
  await readThreadLogs(store, runs);
  expect(read).toHaveBeenCalledWith('run', { afterSeq: 0 }, 200);
  read.mockClear();
  const { logs } = await readThreadLogs(store, runs, { pageSize: 1 });
  expect(ids(threadEntries(logs))).toEqual(['u1', 'u2']);
  expect(read.mock.calls).toEqual([0, 1, 2].map((afterSeq) => ['run', { afterSeq }, 1]));
});

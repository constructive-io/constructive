import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness } from '../src/harness';
import { buildHostTranscriptHandoff, HostEngine } from '../src/host-engine';
import { until } from './test-helpers';

test('a chat snapshot says what time the host read it at', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-clock-'));
  const engine = new HostEngine({
    hostId: 'h1',
    kind: 'headless',
    harness: { name: 'idle', listModels: async () => [], createSession: async () => assert.fail() },
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });

  const before = Date.now();
  const snapshot = await engine.getChatSnapshot(chat.id);
  const after = Date.now();

  assert.ok(snapshot?.now !== undefined && snapshot.now >= before && snapshot.now <= after);
});

test('a chat that is read in the middle of an answer comes with what is written so far', async () => {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const engine = new HostEngine({
    hostId: 'h1',
    kind: 'headless',
    harness: createScriptedHarness(async ({ callbacks }) => {
      callbacks.onThinkingDelta('Hm');
      callbacks.onTextDelta('The first ');
      callbacks.onTextDelta('half');
      await finished;
      callbacks.onTextDelta(' and the rest');
      return { finalText: '' };
    }),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-')) }],
  });
  const { id } = await engine.createChat({ workspaceId: 'ws' });
  const read = async () => (await engine.getChatSnapshot(id))!;
  const pieces: string[] = [];
  engine.events.subscribe(({ payload }) => {
    if (payload.kind === 'text_delta') pieces.push(payload.messageId);
  });

  assert.equal((await read()).streamingMessage, undefined);
  await engine.prompt(id, { text: 'go' });
  const half = await until(async () => (await read()).streamingMessage);
  assert.deepEqual(half, { id: pieces[0], text: 'The first half', thinking: 'Hm' });

  finish();
  const done = await until(async () => (await read()).activeTurnId === null && (await read()));
  assert.equal(done.streamingMessage, undefined);
  assert.equal(done.messages.at(-1)!.text, 'The first half and the rest');
  assert.equal(done.messages.at(-1)!.id, pieces[0]);
});

test('another agent gets a prompt that waited after the answer before it, also from the same millisecond', () => {
  const says = (role: 'user' | 'assistant', text: string, at: number) => ({ id: text, role, text, at });
  const handoff = buildHostTranscriptHandoff(
    [says('user', 'ask-1', 1), says('assistant', 'answer-1', 5), says('user', 'ask-2', 5), says('assistant', 'answer-2', 9)],
    [{ id: 't', turnId: 'turn-1', name: 'ls', input: {}, status: 'ok', output: 'listed', startedAt: 2, endedAt: 5 }],
    'pi',
  )!;
  assert.deepEqual(handoff.summaryText.match(/(ask|answer)-\d|listed/g), ['ask-1', 'listed', 'answer-1', 'ask-2', 'answer-2']);
});

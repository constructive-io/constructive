import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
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

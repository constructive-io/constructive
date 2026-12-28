import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { HostHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';

async function until<T>(read: () => Promise<T | undefined | false>): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out');
}

test('a harness that cannot start a session ends the turn with its error instead of crashing the host', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-session-'));
  const harness: HostHarness = {
    name: 'broken',
    listModels: async () => [],
    createSession: async () => {
      throw new Error('missing API key');
    },
  };
  const engine = new HostEngine({
    hostId: 'h1',
    kind: 'headless',
    harness,
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });

  await engine.prompt(chat.id, { text: 'go' });
  const snapshot = await until(async () => {
    const next = await engine.getChatSnapshot(chat.id);
    return next && next.chat.status === 'error' && next;
  });

  assert.equal(snapshot.activeTurnId, null);
  const end = engine.events
    .forChat(chat.id)
    .flatMap(({ payload }) => (payload.kind === 'turn_end' ? [payload] : []));
  assert.equal(end.length, 1);
  assert.equal(end[0].ok, false);
  assert.equal(end[0].error, 'missing API key');
  const kinds = engine.events.forChat(chat.id).map(({ payload }) => payload.kind);
  assert.ok(kinds.indexOf('turn_start') < kinds.indexOf('turn_end'));
});

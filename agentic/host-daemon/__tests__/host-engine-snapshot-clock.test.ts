import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { HostEngine } from '../src/host-engine';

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

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { RemoteHostBridge } from '@constructive-db/machine-client';

import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { startHostHttpServer } from '../src/http-server';
import { until } from './test-helpers';

test('HTTP prompts echo valid client message IDs on user messages and steers only', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'host-prompt-client-id-'));
  const { promise: release, resolve: releaseTurn } = Promise.withResolvers<void>();
  const engine = new HostEngine({
    initialWorkspaces: [{ id: 'ws', cwd }],
    harness: createScriptedHarness(async () => {
      await release;
      return { finalText: 'done' };
    }),
  });
  const server = await startHostHttpServer({ controller: engine });
  const bridge = new RemoteHostBridge({
    relayUrl: server.baseUrl,
    databaseId: 'local',
    machineId: 'local',
    label: 'Local',
    local: true,
    getBearer: () => server.token,
  });
  try {
    const chat = await engine.createChat({ workspaceId: 'ws' });
    const first = await bridge.prompt(chat.id, { text: 'first', clientMessageId: '  first-id  ' });
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === first.turnId);
    expect(await bridge.prompt(chat.id, {
      text: 'steer',
      whenBusy: 'steer',
      clientMessageId: 'steer-id',
    })).toEqual({ turnId: first.turnId, steered: true });
    expect(await bridge.prompt(chat.id, { text: 'second', clientMessageId: 'second-id' }))
      .toMatchObject({ steered: false });

    for (const [text, clientMessageId] of [['blank', '   '], ['non-string', 42], ['missing', undefined]]) {
      const response = await fetch(`${server.baseUrl}/chats/${chat.id}/prompt`, {
        method: 'POST',
        headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ text, clientMessageId }),
      });
      expect(response.status).toBe(202);
      await response.json();
    }
    releaseTurn();

    const echoes = await until(async () => {
      const prompts = engine.events.forChat(chat.id).flatMap(({ payload }) =>
        payload.kind === 'user_message' || payload.kind === 'steered' ? [payload] : [],
      );
      return prompts.length === 6 && prompts;
    });
    const expected = [
      ['user_message', 'first', 'first-id'],
      ['steered', 'steer', 'steer-id'],
      ['user_message', 'second', 'second-id'],
      ['user_message', 'blank', undefined],
      ['user_message', 'non-string', undefined],
      ['user_message', 'missing', undefined],
    ];
    expect(echoes.map(({ kind, message }) => [kind, message.text, message.clientMessageId]))
      .toEqual(expected);
    const snapshot = await bridge.getChatSnapshot(chat.id);
    expect(snapshot?.messages.filter(({ role }) => role === 'user')
      .map(({ text, clientMessageId }) => [text, clientMessageId])).toEqual(expected.map((row) => row.slice(1)));
    expect(snapshot?.messages.find(({ text }) => text === 'non-string')).not.toHaveProperty('clientMessageId');
  } finally {
    releaseTurn();
    await server.close();
    await engine.dispose();
    await fs.rm(cwd, { recursive: true, force: true });
  }
});

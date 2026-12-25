import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { type AcpDriverConfig, createAcpDriver } from '../src/drivers';
import { createDriverHostHarness, type HostHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { until } from './test-helpers';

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

/** A host whose agent is a real process that behaves as told. */
async function openAcp(args: string[], config: Partial<AcpDriverConfig> = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-acp-'));
  const agent = path.join(__dirname, 'fixtures', 'acp-agent.cjs');
  const driver = createAcpDriver({
    id: 'acp:test',
    command: process.execPath,
    args: [agent, args[0], path.join(dir, 'died'), ...args.slice(1)],
    ...config,
  });
  const logged: Array<string | undefined> = [];
  const engine = new HostEngine({
    harness: createDriverHostHarness(driver),
    initialWorkspaces: [{ id: 'ws', cwd: dir }],
    turnRetry: { initialMs: 10 },
    onTurnDegraded: (detail) => logged.push(detail),
  });
  const shown: Array<string | undefined> = [];
  engine.events.subscribe(({ payload }) => {
    if (payload.kind === 'chat_updated') shown.push(payload.chat.retrying);
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });
  const run = async (text: string) => {
    const { turnId } = await engine.prompt(chat.id, { text });
    return until(async () => {
      for (const { payload } of engine.events.forChat(chat.id)) {
        if (payload.kind === 'turn_end' && payload.turnId === turnId) return payload;
      }
      return undefined;
    });
  };
  return { engine, logged, shown, run };
}

test('a retry after the agent died on the network starts a new agent, and says why it waits', async () => {
  const { engine, logged, shown, run } = await openAcp(['dying', 'read ECONNRESET']);
  assert.equal((await run('go')).ok, true);

  assert.match(logged[0]!, /ECONNRESET/);
  assert.equal(logged[1], undefined);
  assert.deepEqual([...new Set(shown.filter(Boolean))], [logged[0]]);
  assert.equal(shown.at(-1), undefined);
  await engine.dispose();
});

test('a chat whose agent crashed gets a new one with the next prompt', async () => {
  const { engine, run } = await openAcp(['dying', 'panic']);
  assert.match((await run('go')).error!, /panic/);
  assert.equal((await run('again')).ok, true);
  await engine.dispose();
});

test('an agent that never starts ends the turn instead of being tried forever', async () => {
  const { engine, run } = await openAcp(['mute'], { initTimeoutMs: 100, closeGraceMs: 100 });
  assert.match((await run('go')).error!, /initialize.*timed out/);
  await engine.dispose();
});

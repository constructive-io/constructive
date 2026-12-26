import assert from 'node:assert/strict';
import dns from 'node:dns';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { WebSocketServer } from 'ws';

import { createScriptedHarness, type ScriptedTurnHandler } from '../src/harness.js';
import { HostEngine } from '../src/host-engine.js';
import { createFallbackLookup, diagnoseNetwork, type NetworkProbes } from '../src/network-diagnosis.js';
import { createRunLogSyncMirror } from '../src/sync-mirror.js';
import { ConstructiveTunnelTransport } from '../src/tunnel-transport.js';

const MINUTE = 60_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'chaos-'));

function netError(code: string): Error {
  return Object.assign(new Error(`connect ${code} api.example.com`), { code });
}

/** A run log with the UNIQUE (run_id, seq) guard, behind a switchable outage. */
function fakeRunLog() {
  const db = {
    down: null as Error | null,
    runs: [] as Array<{ id: string; threadId: string; status: string; lastEventSeq?: number }>,
    events: [] as Array<{ runId: string; seq: number; entry: any }>,
  };
  const up = () => {
    if (db.down) throw db.down;
  };
  const gql = {
    async listRuns(threadId: string) {
      up();
      return db.runs.filter((r) => r.threadId === threadId);
    },
    async createRun(input: { threadId: string; status: string }) {
      up();
      const run = { id: `run-${db.runs.length + 1}`, ...input };
      db.runs.push(run);
      return run;
    },
    async getRun(id: string) {
      up();
      return db.runs.find((r) => r.id === id) ?? null;
    },
    async updateRun(id: string, patch: object) {
      up();
      Object.assign(db.runs.find((r) => r.id === id)!, patch);
    },
    async appendEvent(event: { runId: string; seq: number; entry: unknown }) {
      up();
      assert.ok(!db.events.some((e) => e.runId === event.runId && e.seq === event.seq));
      db.events.push(event);
    },
    async read(runId: string, opts: { afterSeq?: number; limit?: number } = {}) {
      up();
      return db.events
        .filter((e) => e.runId === runId && e.seq > (opts.afterSeq ?? 0))
        .slice(0, opts.limit);
    },
  };
  return { db, gql: gql as never };
}

async function settle(until: () => boolean, stepMs = 1_000, maxSteps = 2_000): Promise<number> {
  let elapsed = 0;
  for (let i = 0; i < maxSteps && !until(); i++) {
    jest.advanceTimersByTime(stepMs);
    elapsed += stepMs;
    for (let j = 0; j < 20; j++) await new Promise((r) => setImmediate(r));
  }
  assert.ok(until(), 'never recovered');
  return elapsed;
}

const snapshotOf = async (engine: HostEngine, chatId: string) =>
  (await engine.getChatSnapshot(chatId))!;
const activeTurn = async (engine: HostEngine, chatId: string) =>
  (await snapshotOf(engine, chatId)).activeTurnId;

async function startChat(engine: HostEngine) {
  const workspace = await engine.addWorkspace({ cwd: tmp() });
  return (await engine.createChat({ workspaceId: workspace.id })).id;
}

/** Runs one tool, then loses the network until `net.up`. */
function flakyHandler(net: { up: boolean; code: string }, prompts: string[]): ScriptedTurnHandler {
  return async ({ prompt, callbacks }) => {
    prompts.push(prompt);
    if (prompts.length === 1) {
      callbacks.onToolStart({ id: 'push', name: 'bash', input: { command: 'git push' } });
      callbacks.onToolEnd({ id: 'push', output: 'ok' });
    }
    if (!net.up) throw netError(net.code);
    return { finalText: 'done' };
  };
}

async function outage(code: string, durationMs: number) {
  jest.useFakeTimers({ doNotFake: ['Date', 'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval'] });
  try {
    const { db, gql } = fakeRunLog();
    const mirror = createRunLogSyncMirror({ gql });
    const net = { up: false, code };
    const prompts: string[] = [];
    const degraded: Array<string | undefined> = [];
    const engine = new HostEngine({
      harness: createScriptedHarness(flakyHandler(net, prompts)),
      stateDir: tmp(),
      mirror,
      onTurnDegraded: (detail) => degraded.push(detail),
    });
    db.down = netError(code);
    const chatId = await startChat(engine);
    await engine.prompt(chatId, { text: 'ship it' });

    let elapsed = 0;
    while (elapsed < durationMs) {
      jest.advanceTimersByTime(5_000);
      elapsed += 5_000;
      for (let j = 0; j < 20; j++) await new Promise((r) => setImmediate(r));
    }
    assert.notEqual(await activeTurn(engine, chatId), null, 'the turn gave up');
    assert.match(degraded.at(-1)!, new RegExp(code));
    assert.equal(db.events.length, 0);

    net.up = true;
    db.down = null;
    const recoveredIn = await settle(
      () => degraded.at(-1) === undefined && db.runs[0]?.status === 'idle',
    );
    assert.ok(recoveredIn <= 2 * MINUTE, `took ${recoveredIn}ms`);
    assert.equal(await activeTurn(engine, chatId), null);
    // The tool that already ran is not replayed, and nothing is written twice.
    assert.equal(prompts.filter((p) => p === 'ship it').length, 1);
    assert.match(prompts.at(-1)!, /Continue from where you left off/);
    const written = JSON.stringify(db.events.map((e) => e.entry));
    assert.equal(written.split('"ship it"').length - 1, 1);
    assert.equal(new Set(db.events.map((e) => e.entry.id)).size, db.events.length);
    assert.equal(db.runs.length, 1);
    await engine.dispose();
  } finally {
    jest.useRealTimers();
  }
}

describe('chaos', () => {
  test('total network loss for 15 minutes', () => outage('ENOTFOUND', 15 * MINUTE));

  test('Postgres restart', () => outage('57P01', 2 * MINUTE));

  test('the tunnel outlasts 15 minutes of failed lookups, then connects on a broken resolver', async () => {
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise((r) => server.once('listening', r));
    server.on('connection', (socket) => socket.send(JSON.stringify({ type: 'enrolled', machineId: 'machine', principalId: 'p', credential: 'lane', expiresAt: Date.now() + 3_600_000 })));
    const { port } = server.address() as { port: number };

    let resolver: 'up' | 'down' = 'down';
    let lookups = 0;
    const system = ((_host: string, _opts: unknown, cb: (...args: unknown[]) => void) => {
      lookups++;
      if (resolver === 'up') cb(null, [{ address: '127.0.0.1', family: 4 }]);
      else cb(netError('ENOTFOUND'));
    }) as unknown as typeof dns.lookup;

    jest.useFakeTimers({ doNotFake: ['Date', 'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval'] });
    const transport = new ConstructiveTunnelTransport({
      relayUrl: `ws://relay.test:${port}`,
      databaseId: 'db',
      machineId: 'machine',
      enrollmentToken: 'cnc_hat_test',
      daemonBaseUrl: 'http://127.0.0.1:1',
      daemonToken: 'token',
      getFacts: () => ({}) as never,
      lookup: createFallbackLookup(path.join(tmp(), 'dns.json'), system),
    });
    const online = () => transport.status === 'online';
    try {
      transport.start();
      for (let elapsed = 0; elapsed < 15 * MINUTE; elapsed += 5_000) {
        jest.advanceTimersByTime(5_000);
        for (let j = 0; j < 20; j++) await new Promise((r) => setImmediate(r));
      }
      assert.equal(transport.status, 'unreachable');
      assert.ok(lookups > 15, `only ${lookups} attempts`);

      resolver = 'up';
      assert.ok((await settle(online)) <= MINUTE);

      resolver = 'down';
      for (const socket of server.clients) socket.terminate();
      await settle(() => !online(), 1);
      await settle(online);
    } finally {
      await transport.stop();
      server.close();
      jest.useRealTimers();
    }
  });

  test('a restarted host continues the interrupted turn and writes what was still owed', async () => {
    const { db, gql } = fakeRunLog();
    const stateDir = tmp();
    const prompts: string[] = [];
    const net = { up: false, code: 'ECONNRESET' };
    const start = () => {
      const mirror = createRunLogSyncMirror({ gql });
      const harness = createScriptedHarness(flakyHandler(net, prompts));
      const engine = new HostEngine({ harness, stateDir, mirror });
      engine.resumeWork();
      return { mirror, engine };
    };
    const first = start();
    db.down = netError('ECONNREFUSED');
    const chatId = await startChat(first.engine);
    await first.engine.prompt(chatId, { text: 'ship it' });
    await new Promise((r) => setTimeout(r, 20));
    await first.engine.dispose();

    net.up = true;
    db.down = null;
    const second = start();
    for (let i = 0; i < 100 && db.runs[0]?.status !== 'idle'; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.match(prompts.at(-1)!, /Continue from where you left off/);
    const { messages } = await snapshotOf(second.engine, chatId);
    assert.equal(messages.filter((m) => m.role === 'user').length, 1);
    assert.equal(JSON.stringify(db.events).split('"ship it"').length - 1, 1);
    await second.engine.dispose();
  });

  test('a prompt queued behind an interrupted turn does not replace its checkpoint', async () => {
    const stateDir = tmp();
    const prompts: string[] = [];
    const net = { up: false, code: 'ECONNRESET' };
    const start = () =>
      new HostEngine({
        harness: createScriptedHarness(flakyHandler(net, prompts)),
        stateDir,
      });
    const first = start();
    const chatId = await startChat(first);
    await first.prompt(chatId, { text: 'ship it' });
    await first.prompt(chatId, { text: 'then tag it' });
    await new Promise((r) => setTimeout(r, 20));
    await first.dispose();
    await new Promise((r) => setTimeout(r, 20));

    net.up = true;
    const second = start();
    second.resumeWork();
    for (let i = 0; i < 100 && prompts.length < 3; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.match(prompts[1]!, /Continue from where you left off[\s\S]*ship it/);
    assert.equal(prompts[2], 'then tag it');
    const { messages } = await snapshotOf(second, chatId);
    assert.deepEqual(
      messages.filter((m) => m.role === 'user').map((m) => m.text),
      ['ship it', 'then tag it'],
    );
    await second.dispose();
  });

  test('a turn that keeps taking the host down is given up after two resumes', async () => {
    const stateDir = tmp();
    let ran = 0;
    const engines: HostEngine[] = [];
    // No host is disposed while the turn runs, as after a crash.
    const start = () => {
      const harness = createScriptedHarness(() => (ran++, new Promise(() => {})));
      const engine = new HostEngine({ harness, stateDir });
      engine.resumeWork();
      engines.push(engine);
      return engine;
    };
    const chatId = await startChat(start());
    await engines[0].prompt(chatId, { text: 'pkill node' });
    for (let i = 1; i <= 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      start();
    }
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(ran, 3);
    const last = engines.at(-1)!;
    assert.equal((await snapshotOf(last, chatId)).chat.status, 'error');
    const end = last.events.forChat(chatId).findLast(({ payload }) => payload.kind === 'turn_end');
    assert.match((end!.payload as { error: string }).error, /stopped 3 times/);
    for (const engine of engines) await engine.dispose();
  });

  test('a turn the user stopped does not run again when the host restarts meanwhile', async () => {
    const stateDir = tmp();
    const prompts: string[] = [];
    const start = () =>
      new HostEngine({
        harness: createScriptedHarness(({ prompt }) => {
          prompts.push(prompt);
          return new Promise(() => {});
        }),
        stateDir,
      });
    const first = start();
    const chatId = await startChat(first);
    await first.prompt(chatId, { text: 'drop the table' });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(await first.interrupt(chatId), { stopped: true });

    // The agent has not wound down yet.
    const second = start();
    second.resumeWork();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(prompts, ['drop the table']);
    await second.dispose();
    await first.dispose();
  });

  test('a resumed turn keeps its attachments', async () => {
    const stateDir = tmp();
    const seen: Array<string | undefined> = [];
    let up = false;
    const start = () =>
      new HostEngine({
        harness: createScriptedHarness(async ({ images }) => {
          seen.push(images?.[0]?.data);
          if (!up) throw netError('ECONNRESET');
          return { finalText: 'done' };
        }),
        stateDir,
      });
    const first = start();
    const chatId = await startChat(first);
    const image = { name: 'shot.png', mimeType: 'image/png', base64: 'aGVsbG8=' };
    await first.prompt(chatId, { text: 'what is this', images: [image] });
    await new Promise((r) => setTimeout(r, 20));
    await first.dispose();

    up = true;
    const second = start();
    second.resumeWork();
    for (let i = 0; i < 100 && seen.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.deepEqual(seen, ['aGVsbG8=', 'aGVsbG8=']);
    await second.dispose();
  });

  test('steering sent while a turn waits to retry reaches the next attempt', async () => {
    const prompts: string[] = [];
    const engine = new HostEngine({
      harness: createScriptedHarness(async ({ prompt }) => {
        prompts.push(prompt);
        if (prompts.length === 1) throw netError('ECONNRESET');
        return { finalText: 'done' };
      }),
      stateDir: tmp(),
      turnRetry: { initialMs: 50 },
    });
    const chatId = await startChat(engine);
    await engine.prompt(chatId, { text: 'ship it' });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(await engine.steer(chatId, 'skip the tag'), { steered: true });
    for (let i = 0; i < 100 && prompts.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(prompts[1], 'ship it\n\nskip the tag');
    await engine.dispose();
  });

  test('a tool cut off by a restart is not recorded as a success', async () => {
    const { db, gql } = fakeRunLog();
    const stateDir = tmp();
    const mirror = createRunLogSyncMirror({ gql });
    let calls = 0;
    const harness = createScriptedHarness(async ({ callbacks }) => {
      if (++calls === 1) {
        callbacks.onToolStart({ id: 'push', name: 'bash', input: { command: 'git push' } });
        await new Promise(() => {});
      }
      return { finalText: 'done' };
    });
    // The first host is never disposed, as after a crash.
    const first = new HostEngine({ harness, stateDir });
    const chatId = await startChat(first);
    await first.prompt(chatId, { text: 'ship it' });
    await new Promise((r) => setTimeout(r, 20));

    const second = new HostEngine({ harness, stateDir, mirror });
    const result = () => db.events.find((e) => e.entry.message?.role === 'toolResult');
    for (let i = 0; i < 100 && !result(); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(result()?.entry.message.isError, true);
    await second.dispose();
  });

  test('a refused credential ends the turn instead of retrying', async () => {
    let calls = 0;
    const engine = new HostEngine({
      harness: createScriptedHarness(async () => {
        calls++;
        throw new Error('API Error: 401 authentication_error');
      }),
      stateDir: tmp(),
    });
    const chatId = await startChat(engine);
    await engine.prompt(chatId, { text: 'hi' });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(await activeTurn(engine, chatId), null);
    assert.equal(calls, 1);
    await engine.dispose();
  });

  test('broken DNS with working IP is named, and the last good address still connects', async () => {
    const broken = () => Promise.reject(netError('ENOTFOUND'));
    const probes: NetworkProbes = {
      hasInterface: () => true,
      reachIp: async () => {},
      systemResolve: broken,
      directResolve: async () => '192.0.2.7',
      handshake: async () => {},
    };
    const diagnosis = await diagnoseNetwork('wss://api.example.com/connect', probes);
    assert.equal(diagnosis.layer, 'dns');
    assert.match(diagnosis.detail, /api\.example\.com.*raw network OK.*system resolver is broken/);

    let resolverUp = true;
    const lookup = ((_host: string, _opts: unknown, cb: (...args: unknown[]) => void) =>
      resolverUp
        ? cb(null, [{ address: '192.0.2.7', family: 4 }])
        : cb(netError('ENOTFOUND'))) as unknown as typeof dns.lookup;
    const file = path.join(tmp(), 'dns.json');
    const resolve = (fn: ReturnType<typeof createFallbackLookup>) =>
      new Promise((ok, fail) =>
        fn('api.example.com', {}, (err, address) => (err ? fail(err) : ok(address))),
      );
    await resolve(createFallbackLookup(file, lookup));
    resolverUp = false;
    assert.equal(await resolve(createFallbackLookup(file, lookup)), '192.0.2.7');
  });

  test('a private name is never sent to public DNS', async () => {
    const asked: string[] = [];
    const probes: NetworkProbes = {
      hasInterface: () => true,
      reachIp: async () => {},
      systemResolve: () => Promise.reject(netError('ENOTFOUND')),
      directResolve: async (host) => {
        asked.push(host);
        return '192.0.2.7';
      },
      handshake: async () => {},
    };
    for (const host of ['relay', 'relay.corp', 'relay.internal']) {
      assert.equal((await diagnoseNetwork(`wss://${host}/`, probes)).layer, 'dns');
    }
    assert.deepEqual(asked, []);
  });

  test('every address of a host survives a broken resolver', async () => {
    const addresses = [
      { address: '192.0.2.7', family: 4 },
      { address: '192.0.2.8', family: 4 },
    ];
    let resolverUp = true;
    const lookup = ((_host: string, _opts: unknown, cb: (...args: unknown[]) => void) =>
      resolverUp ? cb(null, addresses) : cb(netError('ENOTFOUND'))) as unknown as typeof dns.lookup;
    const file = path.join(tmp(), 'dns.json');
    const resolveAll = () =>
      new Promise((ok, fail) =>
        createFallbackLookup(file, lookup)('api.example.com', { all: true }, (err, found) =>
          err ? fail(err) : ok(found),
        ),
      );
    await resolveAll();
    resolverUp = false;
    assert.deepEqual(await resolveAll(), addresses);
  });
});

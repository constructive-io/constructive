import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { RemoteHostBridge, SseStreamParser } from '@constructive-db/machine-client';

import {
  loadHeadlessConfig,
  resolveHeadlessPermissionMode,
  resolveStartHarnessKind,
  runCli,
} from '../src/cli';
import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { startHostHttpServer } from '../src/http-server';
import type { HostEvent } from '../src/types';
import { until } from './test-helpers';

async function captureConsole<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; stdout: string[]; stderr: string[] }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...args: unknown[]) => {
    stdout.push(args.map(String).join(' '));
  };
  console.error = (...args: unknown[]) => {
    stderr.push(args.map(String).join(' '));
  };
  try {
    return { result: await fn(), stdout, stderr };
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

function enroll(dir: string, extraArgs: string[] = []) {
  return captureConsole(() =>
    runCli([
      'enroll',
      '--dir',
      dir,
      '--relay',
      'wss://relay.example.com',
      '--machine',
      'm-1',
      '--database',
      'db-1',
      '--owner',
      'user-1',
      '--root',
      `${dir}-projects`,
      ...extraArgs,
    ]),
  );
}

async function openSseReader(url: string, token: string) {
  const ac = new AbortController();
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: ac.signal,
  });
  assert.equal(res.status, 200);
  const events: HostEvent[] = [];
  let gaps = 0;
  const parser = new SseStreamParser({
    onEvent: (ev) => events.push(ev),
    onGap: () => {
      gaps += 1;
    },
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const pump = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
      }
    } catch {
      // Aborted on shutdown
    }
  })();
  return {
    events,
    get gaps() {
      return gaps;
    },
    close: async () => {
      ac.abort();
      await pump;
    },
  };
}

test('resolveHeadlessPermissionMode enforces precedence, boolean overrides, and conflict errors', () => {
  assert.deepEqual(resolveHeadlessPermissionMode({ env: {} }), { effective: 'full' });
  assert.deepEqual(resolveHeadlessPermissionMode({ env: {}, configMode: 'ask' }), {
    effective: 'ask',
    initial: 'ask',
  });
  assert.deepEqual(
    resolveHeadlessPermissionMode({ env: {}, configMode: 'ask', persistedMode: 'full' }),
    { effective: 'full', initial: 'ask' },
  );
  assert.deepEqual(
    resolveHeadlessPermissionMode({
      env: { CONSTRUCTIVE_HOST_PERMISSION_MODE: 'full' },
      configMode: 'ask',
      persistedMode: 'workspace',
    }),
    { effective: 'full', override: 'full', initial: 'ask' },
  );
  assert.equal(
    resolveHeadlessPermissionMode({ env: { CONSTRUCTIVE_HOST_YOLO: '1' }, configMode: 'ask' })
      .effective,
    'full',
  );
  assert.equal(
    resolveHeadlessPermissionMode({
      env: { CONSTRUCTIVE_HOST_YOLO: '0', CONSTRUCTIVE_HOST_PERMISSION_MODE: 'ask' },
      configMode: 'full',
    }).effective,
    'ask',
  );

  // CLI overrides env; explicit --yolo=false / --yolo=0 suppresses CONSTRUCTIVE_HOST_YOLO=1
  assert.equal(
    resolveHeadlessPermissionMode({
      argv: ['--yolo'],
      env: { CONSTRUCTIVE_HOST_PERMISSION_MODE: 'ask' },
      persistedMode: 'ask',
    }).effective,
    'full',
  );
  assert.equal(
    resolveHeadlessPermissionMode({
      argv: ['--permission-mode=ask'],
      env: { CONSTRUCTIVE_HOST_YOLO: '1' },
      persistedMode: 'full',
    }).effective,
    'ask',
  );
  assert.deepEqual(
    resolveHeadlessPermissionMode({
      argv: ['--yolo=false'],
      env: { CONSTRUCTIVE_HOST_YOLO: '1' },
      persistedMode: 'ask',
      configMode: 'workspace',
    }),
    { effective: 'ask', initial: 'workspace' },
  );
  assert.deepEqual(
    resolveHeadlessPermissionMode({
      argv: ['--yolo=0'],
      env: { CONSTRUCTIVE_HOST_YOLO: '1' },
      configMode: 'ask',
    }),
    { effective: 'ask', initial: 'ask' },
  );

  // Rejects conflicts and invalid values
  assert.match(
    resolveHeadlessPermissionMode({ argv: ['--yolo', '--permission-mode', 'ask'], env: {} })
      .error ?? '',
    /Conflicting flags/,
  );
  assert.match(
    resolveHeadlessPermissionMode({
      argv: ['--yolo=false', '--permission-mode', 'full'],
      env: {},
    }).error ?? '',
    /Conflicting flags/,
  );
  assert.match(
    resolveHeadlessPermissionMode({
      env: { CONSTRUCTIVE_HOST_YOLO: '1', CONSTRUCTIVE_HOST_PERMISSION_MODE: 'ask' },
    }).error ?? '',
    /Conflicting environment variables/,
  );
  assert.match(
    resolveHeadlessPermissionMode({ argv: ['--yolo=bogus'], env: {} }).error ?? '',
    /Invalid --yolo/,
  );
  assert.match(
    resolveHeadlessPermissionMode({ env: { CONSTRUCTIVE_HOST_YOLO: 'bogus' } }).error ?? '',
    /Invalid CONSTRUCTIVE_HOST_YOLO/,
  );
  assert.match(
    resolveHeadlessPermissionMode({ argv: ['--permission-mode', 'yolo'], env: {} }).error ?? '',
    /Invalid --permission-mode/,
  );

  // --scripted=false / 0 does not select scripted harness; invalid boolean is rejected
  assert.equal(resolveStartHarnessKind(['--scripted']).harnessKind, 'scripted');
  assert.equal(resolveStartHarnessKind(['--scripted=false']).harnessKind, 'pi');
  assert.equal(resolveStartHarnessKind(['--scripted=0']).harnessKind, 'pi');
  assert.match(resolveStartHarnessKind(['--scripted=bogus']).error ?? '', /Invalid --scripted/);
});

test('CLI enroll and status persist and report effective permissionMode and reject invalid flags', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-cli-perm-'));
  const prevEnv = {
    token: process.env.MACHINE_ENROLLMENT_TOKEN,
    yolo: process.env.CONSTRUCTIVE_HOST_YOLO,
    perm: process.env.CONSTRUCTIVE_HOST_PERMISSION_MODE,
  };
  process.env.MACHINE_ENROLLMENT_TOKEN = 'enroll-secret-token';
  delete process.env.CONSTRUCTIVE_HOST_YOLO;
  delete process.env.CONSTRUCTIVE_HOST_PERMISSION_MODE;

  try {
    const badEnroll = await enroll(dir, ['--permission-mode', 'bogus']);
    assert.equal(badEnroll.result, 1);
    assert.match(badEnroll.stderr.join('\n'), /Invalid --permission-mode/);
    assert.equal(loadHeadlessConfig(dir), null);

    const conflictEnroll = await enroll(dir, ['--yolo', '--permission-mode', 'ask']);
    assert.equal(conflictEnroll.result, 1);
    assert.match(conflictEnroll.stderr.join('\n'), /Conflicting flags/);

    assert.equal((await enroll(dir, ['--yolo'])).result, 0);
    assert.equal(loadHeadlessConfig(dir)?.permissionMode, 'full');

    const statusYolo = await captureConsole(() => runCli(['status', '--dir', dir]));
    assert.equal(statusYolo.result, 0);
    const parsed = JSON.parse(statusYolo.stdout[0]) as Record<string, unknown>;
    assert.equal(parsed.permissionMode, 'full');
    assert.equal('enrollmentToken' in parsed, false);

    assert.equal((await enroll(dir, ['--permission-mode', 'ask'])).result, 0);
    process.env.CONSTRUCTIVE_HOST_YOLO = '1';
    const statusEnv = await captureConsole(() => runCli(['status', '--dir', dir]));
    assert.equal(
      (JSON.parse(statusEnv.stdout[0]) as { permissionMode: string }).permissionMode,
      'full',
    );

    const statusDisabled = await captureConsole(() =>
      runCli(['status', '--dir', dir, '--yolo=false']),
    );
    assert.equal(
      (JSON.parse(statusDisabled.stdout[0]) as { permissionMode: string }).permissionMode,
      'ask',
    );
    delete process.env.CONSTRUCTIVE_HOST_YOLO;

    const badScripted = await captureConsole(() =>
      runCli(['start', '--dir', dir, '--scripted=bogus']),
    );
    assert.equal(badScripted.result, 1);
    assert.match(badScripted.stderr.join('\n'), /Invalid --scripted/);
  } finally {
    if (prevEnv.token === undefined) delete process.env.MACHINE_ENROLLMENT_TOKEN;
    else process.env.MACHINE_ENROLLMENT_TOKEN = prevEnv.token;
    if (prevEnv.yolo === undefined) delete process.env.CONSTRUCTIVE_HOST_YOLO;
    else process.env.CONSTRUCTIVE_HOST_YOLO = prevEnv.yolo;
    if (prevEnv.perm === undefined) delete process.env.CONSTRUCTIVE_HOST_PERMISSION_MODE;
    else process.env.CONSTRUCTIVE_HOST_PERMISSION_MODE = prevEnv.perm;
    await fs.rm(`${dir}-projects`, { recursive: true, force: true });
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HostEngine keeps transient CLI override out of host-state.json, preserves config fallback, and skips redundant writes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-perm-persist-'));
  const stateDir = path.join(dir, 'state');
  const stateFile = path.join(stateDir, 'host-state.json');

  try {
    // Config fallback (initialDefaultPermissionMode) is NOT written into host-state.json on cold boot
    const engine1 = new HostEngine({
      hostId: 'h-persist',
      stateDir,
      harness: createScriptedHarness(),
      initialWorkspaces: [{ id: 'ws-1', name: 'repo', cwd: dir }],
      initialDefaultPermissionMode: 'ask',
    });
    assert.equal(await engine1.getDefaultPermissionMode(), 'ask');
    const disk1 = JSON.parse(await fs.readFile(stateFile, 'utf8')) as Record<string, unknown>;
    assert.equal('defaultPermissionMode' in disk1, false);
    await engine1.dispose();

    // Updating config.json (initialDefaultPermissionMode: 'full') takes effect because nothing persisted yet
    const engine2 = new HostEngine({
      hostId: 'h-persist',
      stateDir,
      harness: createScriptedHarness(),
      initialWorkspaces: [{ id: 'ws-1', name: 'repo', cwd: dir }],
      initialDefaultPermissionMode: 'full',
    });
    assert.equal(await engine2.getDefaultPermissionMode(), 'full');

    // Explicit setDefaultPermissionMode persists to host-state.json and skips redundant repeat calls
    const seen: HostEvent[] = [];
    const unsub = engine2.events.subscribe((ev) => seen.push(ev));
    await engine2.setDefaultPermissionMode('ask');
    const countAfterFirst = seen.length;
    await engine2.setDefaultPermissionMode('ask');
    assert.equal(
      seen.length,
      countAfterFirst,
      'duplicate setDefaultPermissionMode must be a no-op',
    );
    unsub();

    // Explicit setChatPermissionMode skips redundant repeat calls
    const chat = await engine2.createChat({
      workspaceId: 'ws-1',
      title: 'Scoped',
      permissionMode: 'ask',
    });
    const seqBefore = engine2.events.lastSeq();
    await engine2.setChatPermissionMode(chat.id, 'ask');
    assert.equal(
      engine2.events.lastSeq(),
      seqBefore,
      'duplicate setChatPermissionMode must be a no-op',
    );
    await engine2.dispose();

    // Transient CLI --yolo override applies for this run (including pinning new chats),
    // but MUST NOT overwrite persisted defaultPermissionMode ('ask') in host-state.json!
    const engine3 = new HostEngine({
      hostId: 'h-persist',
      stateDir,
      harness: createScriptedHarness(),
      defaultPermissionMode: 'full',
      initialDefaultPermissionMode: 'workspace',
    });
    assert.equal(await engine3.getDefaultPermissionMode(), 'full');
    const yoloChat = await engine3.createChat({ workspaceId: 'ws-1', title: 'One-shot YOLO' });
    await engine3.prompt(yoloChat.id, { text: 'hello' });
    await until(async () => (await engine3.getChatSnapshot(yoloChat.id))?.activeTurnId === null);
    assert.equal((await engine3.getChatSnapshot(yoloChat.id))?.chat.permissionMode, 'full');
    const disk3 = JSON.parse(await fs.readFile(stateFile, 'utf8')) as {
      defaultPermissionMode?: string;
    };
    assert.equal(disk3.defaultPermissionMode, 'ask');
    await engine3.dispose();

    // Next restart without CLI override returns to persisted 'ask'
    const engine4 = new HostEngine({
      hostId: 'h-persist',
      stateDir,
      harness: createScriptedHarness(),
      initialDefaultPermissionMode: 'workspace',
    });
    assert.equal(await engine4.getDefaultPermissionMode(), 'ask');
    assert.equal((await engine4.getChatSnapshot(yoloChat.id))?.chat.permissionMode, 'full');
    await engine4.dispose();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HostEngine auto-approves regular tools in full mode but still blocks desktopOnly approvals', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-yolo-'));
  try {
    const decisions: string[] = [];
    const engine = new HostEngine({
      hostId: 'h-yolo',
      harness: createScriptedHarness(async ({ prompt, callbacks }) => {
        const desktopOnly = prompt === 'plan';
        callbacks.onToolStart({
          id: `t-${prompt}`,
          name: desktopOnly ? 'plan_app' : 'bash',
          input: {},
        });
        const d = await callbacks.requestApproval({
          tool: desktopOnly ? 'plan_app' : 'confirm',
          title: desktopOnly ? 'Approve plan?' : 'Run shell command?',
          message: prompt,
          ...(desktopOnly ? { desktopOnly: true } : {}),
        });
        decisions.push(`${prompt}:${d}`);
        callbacks.onToolEnd({ id: `t-${prompt}`, output: d, isError: d === 'deny' });
        return { finalText: d };
      }),
      initialWorkspaces: [{ id: 'ws-1', name: 'repo', cwd: dir }],
      defaultPermissionMode: 'full',
    });

    const events: HostEvent[] = [];
    engine.events.subscribe((ev) => events.push(ev));

    // Regular tool auto-approves in full mode without emitting approval_requested
    const fullChat = await engine.createChat({ workspaceId: 'ws-1', title: 'YOLO' });
    await engine.prompt(fullChat.id, { text: 'bash' });
    await until(async () => (await engine.getChatSnapshot(fullChat.id))?.activeTurnId === null);
    assert.deepEqual(decisions, ['bash:allow']);
    assert.equal(
      events.some((ev) => ev.payload.kind === 'approval_requested'),
      false,
    );

    // desktopOnly: true approval MUST still block even in full mode
    await engine.prompt(fullChat.id, { text: 'plan' });
    const [pending] = await until(async () => {
      const list = await engine.listApprovals(fullChat.id);
      return list.length > 0 && list;
    });
    assert.equal(pending.desktopOnly, true);
    assert.equal(
      events.some(
        (ev) =>
          ev.payload.kind === 'approval_requested' && ev.payload.approval.desktopOnly === true,
      ),
      true,
    );
    await engine.resolveApproval(pending.id, 'allow');
    await until(async () => (await engine.getChatSnapshot(fullChat.id))?.activeTurnId === null);
    assert.deepEqual(decisions, ['bash:allow', 'plan:allow']);

    await engine.dispose();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HTTP server validates permission endpoints, guards bad URLs/unknown POSTs, and emits :gap after restart', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-http-perm-'));
  const engine = new HostEngine({
    defaultPermissionMode: 'workspace',
    hostId: 'h-http',
    harness: createScriptedHarness(),
    initialWorkspaces: [{ id: 'ws-1', name: 'repo', cwd: dir }],
  });
  const httpServer = await startHostHttpServer({ controller: engine });

  const authed = (route: string, init?: RequestInit) =>
    fetch(`${httpServer.baseUrl}${route}`, {
      ...init,
      headers: {
        authorization: `Bearer ${httpServer.token}`,
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
        ...init?.headers,
      },
    });

  try {
    // Malformed percent-encoding returns 400 (not 500); unknown POST with bad JSON returns 404 (not 400)
    assert.equal((await authed('/chats/%E0%A4%A/snapshot')).status, 400);
    assert.equal(
      (await authed('/does-not-exist', { method: 'POST', body: '{not-json' })).status,
      404,
    );

    // SSE with stale cursor after daemon restart (empty event log: !bounds && after > 0) emits :gap and still streams live
    const emptyGapStream = await openSseReader(
      `${httpServer.baseUrl}/events/stream?after=42`,
      httpServer.token,
    );
    await until(async () => emptyGapStream.gaps >= 1);

    // Trigger permission mutations and verify REST validation + SSE delivery
    assert.equal(
      (
        await authed('/permissions/default', {
          method: 'POST',
          body: JSON.stringify({ permissionMode: 'invalid' }),
        })
      ).status,
      400,
    );
    const setDef = await authed('/permissions/default', {
      method: 'POST',
      body: JSON.stringify({ permissionMode: 'full' }),
    });
    assert.equal(setDef.status, 200);
    expect(await setDef.json()).toEqual({ permissionMode: 'full' });

    const createRes = await authed('/chats', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: 'ws-1', title: 'Scoped', permissionMode: 'ask' }),
    });
    assert.equal(createRes.status, 200);
    const { chat } = (await createRes.json()) as { chat: { id: string; permissionMode?: string } };
    assert.equal(chat.permissionMode, 'ask');

    assert.equal(
      (
        await authed('/chats/missing/permission-mode', {
          method: 'POST',
          body: JSON.stringify({ permissionMode: 'full' }),
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await authed(`/chats/${chat.id}/permission-mode`, {
          method: 'POST',
          body: JSON.stringify({ permissionMode: 'full' }),
        })
      ).status,
      200,
    );

    await until(async () => {
      const hasDef = emptyGapStream.events.some(
        (ev) =>
          ev.payload.kind === 'permission_mode_changed' &&
          ev.payload.chatId === undefined &&
          ev.payload.permissionMode === 'full',
      );
      const hasChat = emptyGapStream.events.some(
        (ev) =>
          ev.payload.kind === 'permission_mode_changed' &&
          ev.payload.chatId === chat.id &&
          ev.payload.permissionMode === 'full',
      );
      return hasDef && hasChat;
    });
    await emptyGapStream.close();

    // SSE with stale cursor ahead of non-empty bounds (after > bounds.max) also emits :gap and streams live
    const aheadGapStream = await openSseReader(
      `${httpServer.baseUrl}/events/stream?after=999`,
      httpServer.token,
    );
    await until(async () => aheadGapStream.gaps >= 1);
    await engine.setDefaultPermissionMode('workspace');
    await until(async () =>
      aheadGapStream.events.some(
        (ev) =>
          ev.payload.kind === 'permission_mode_changed' &&
          ev.payload.permissionMode === 'workspace',
      ),
    );
    await aheadGapStream.close();
  } finally {
    await httpServer.close();
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('RemoteHostBridge drives real HostHttpServer + HostEngine mid-turn permission switch end-to-end', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-bridge-e2e-perm-'));
  let approvalsSeen = 0;
  const engine = new HostEngine({
    defaultPermissionMode: 'workspace',
    hostId: 'h-bridge-e2e',
    harness: createScriptedHarness(async ({ callbacks }) => {
      for (const step of ['1', '2']) {
        callbacks.onToolStart({ id: `t${step}`, name: 'bash', input: { command: `echo ${step}` } });
        const d = await callbacks.requestApproval({
          tool: 'confirm',
          title: `Run step ${step}?`,
          message: `echo ${step}`,
        });
        approvalsSeen++;
        callbacks.onToolEnd({ id: `t${step}`, output: d });
      }
      return { finalText: 'done' };
    }),
    initialWorkspaces: [{ id: 'ws-1', name: 'repo', cwd: dir }],
  });
  const httpServer = await startHostHttpServer({ controller: engine });
  const bridge = new RemoteHostBridge({
    relayUrl: httpServer.baseUrl,
    databaseId: 'local',
    machineId: 'h-bridge-e2e',
    label: 'Local Headless',
    local: true,
    getBearer: () => httpServer.token,
  });

  try {
    assert.equal(await bridge.getDefaultPermissionMode(), 'workspace');
    expect(await bridge.setDefaultPermissionMode('full')).toEqual({ permissionMode: 'full' });
    assert.equal((await bridge.getOverview()).defaultPermissionMode, 'full');

    const chat = await bridge.createChat({
      workspaceId: 'ws-1',
      title: 'Mid-turn switch',
      permissionMode: 'workspace',
    });
    await bridge.prompt(chat.id, { text: 'run both' });
    const [ask1] = await until(async () => {
      const asks = await bridge.listApprovals(chat.id);
      return asks.length > 0 && asks;
    });

    await bridge.setChatPermissionMode(chat.id, 'full');
    await bridge.resolveApproval(ask1.id, 'allow');

    const snap = await until(async () => {
      const next = await bridge.getChatSnapshot(chat.id);
      return next?.activeTurnId === null && next;
    });
    assert.equal(approvalsSeen, 2);
    assert.equal(snap.chat.permissionMode, 'full');
    assert.equal(snap.pendingApprovals.length, 0);
  } finally {
    bridge.dispose();
    await httpServer.close();
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

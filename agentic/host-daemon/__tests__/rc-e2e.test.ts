// Full End-to-End "RC E2E Test" & Failure-Injection Chaos Suite for
// @constructive-db/host-daemon + RemoteHostBridge + /v2/ Reverse-Tunnel Mux.
//
// Proves the complete clean-slate architecture end-to-end with REAL HTTP,
// REAL WebSockets, REAL SSE replay, REAL git repo, REAL symlink-jail checks,
// and TWO simultaneous clients driving ONE Host Daemon.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  type HostChatSnapshot,
  type HostEvent,
  type HostOverview,
  RemoteHostBridge,
  type StreamSocketLike,
} from '@constructive-db/machine-client';
import {
  decodeTunnelFrame,
  encodeTunnelFrame,
  HEADER_MACHINE_DATABASE,
  HEADER_MACHINE_ID,
  TUNNEL_CLOSE_FORBIDDEN,
  TUNNEL_CLOSE_OFFLINE,
  TUNNEL_CLOSE_REPLACED,
  TUNNEL_HOST_CONNECT_PATH,
  TUNNEL_SUBPROTOCOL,
  type TunnelFrame,
} from '@constructive-db/machine-protocol';
import { WebSocket, WebSocketServer } from 'ws';

import { HostEventLog } from '../src/event-log';
import { createScriptedHarness } from '../src/harness';
import { type BackgroundSyncMirror, HostEngine } from '../src/host-engine';
import { startHostHttpServer } from '../src/http-server';
import { ConstructiveTunnelTransport } from '../src/tunnel-transport';
import { applyHostEventToSnapshot } from './fold-fixture';

// Minimal in-suite /v2/ reverse-tunnel relay speaking the exact wire protocol
// of @constructive-db/machine-relay/src/tunnel.ts (hermetic for CI & local runs).
function startLocalV2Relay(opts: {
  validHostToken: string;
  validClientToken: string;
  databaseId: string;
  machineId: string;
}) {
  let hostWs: WebSocket | null = null;
  let hostFacts: unknown = null;
  const rpcStreams = new Map<
    string,
    { res: http.ServerResponse; headSent: boolean }
  >();
  const wsStreams = new Map<string, WebSocket>();
  let revoked = false;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const auth = req.headers.authorization;
    if (auth !== `Bearer ${opts.validClientToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }

    const prefix = `/v2/databases/${opts.databaseId}/machines/${opts.machineId}`;
    if (url.pathname === `${prefix}/status`) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          online: Boolean(hostWs && hostWs.readyState === WebSocket.OPEN),
          machineId: opts.machineId,
          facts: hostFacts,
          connectedAt: hostWs ? new Date().toISOString() : null,
          activeStreams: rpcStreams.size + wsStreams.size,
          viewerCount: wsStreams.size,
        }),
      );
      return;
    }

    if (url.pathname.startsWith(`${prefix}/rpc/`)) {
      if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'machine offline' }));
        return;
      }
      const routePath = `${url.pathname.slice(`${prefix}/rpc`.length)}${url.search}`;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const streamId = `rpc-${Math.random().toString(36).slice(2)}`;
        rpcStreams.set(streamId, { res, headSent: false });
        const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
        hostWs!.send(
          encodeTunnelFrame({
            type: 'stream_open',
            streamId,
            clientId: 'user-1',
            kind: 'rpc',
            method: req.method ?? 'GET',
            path: routePath,
            headers: { 'content-type': String(req.headers['content-type'] ?? 'application/json') },
            ...(body !== undefined ? { body, encoding: 'utf8' } : {}),
          }),
        );
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => (protocols.has(TUNNEL_SUBPROTOCOL) ? TUNNEL_SUBPROTOCOL : false),
  });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === TUNNEL_HOST_CONNECT_PATH) {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      const mid = req.headers[HEADER_MACHINE_ID];
      const dbid = req.headers[HEADER_MACHINE_DATABASE];
      if (
        revoked ||
        (token !== opts.validHostToken && token !== 'cnc_lane_v1.minted') ||
        mid !== opts.machineId ||
        dbid !== opts.databaseId
      ) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        if (hostWs && hostWs.readyState === WebSocket.OPEN) {
          hostWs.close(TUNNEL_CLOSE_REPLACED, 'replaced');
        }
        hostWs = ws;
        ws.send(
          encodeTunnelFrame({
            type: 'enrolled',
            machineId: opts.machineId,
            principalId: 'principal-1',
            credential: 'cnc_lane_v1.minted',
            expiresAt: Math.floor(Date.now() / 1000) + 900,
          }),
        );
        ws.on('message', (raw) => {
          const frame = decodeTunnelFrame(raw.toString()) as TunnelFrame;
          if (frame.type === 'host_facts') {
            hostFacts = frame.facts;
            return;
          }
          if (frame.type === 'res_head') {
            const rpc = rpcStreams.get(frame.streamId);
            if (rpc && !rpc.headSent) {
              rpc.headSent = true;
              rpc.res.writeHead(frame.status, frame.headers);
            }
            return;
          }
          if (frame.type === 'stream_data') {
            const rpc = rpcStreams.get(frame.streamId);
            if (rpc) {
              rpc.res.write(
                frame.encoding === 'base64' ? Buffer.from(frame.data, 'base64') : frame.data,
              );
              return;
            }
            const clientWs = wsStreams.get(frame.streamId);
            if (clientWs && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(frame.data);
            }
            return;
          }
          if (frame.type === 'stream_end' || frame.type === 'stream_reset') {
            const rpc = rpcStreams.get(frame.streamId);
            if (rpc) {
              rpcStreams.delete(frame.streamId);
              if (!rpc.headSent) rpc.res.writeHead(frame.type === 'stream_reset' ? 502 : 204);
              rpc.res.end();
            }
            const clientWs = wsStreams.get(frame.streamId);
            if (clientWs) {
              wsStreams.delete(frame.streamId);
              clientWs.close(1000);
            }
          }
        });
        ws.on('close', () => {
          if (hostWs === ws) hostWs = null;
          for (const [sid, cws] of [...wsStreams]) {
            wsStreams.delete(sid);
            cws.close(TUNNEL_CLOSE_OFFLINE, 'host offline');
          }
        });
      });
      return;
    }

    const streamPath = `/v2/databases/${opts.databaseId}/machines/${opts.machineId}/stream`;
    if (url.pathname === streamPath) {
      const subs = String(req.headers['sec-websocket-protocol'] ?? '')
        .split(',')
        .map((s) => s.trim());
      if (subs[0] !== TUNNEL_SUBPROTOCOL || subs[1] !== opts.validClientToken) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
        socket.write('HTTP/1.1 404 Machine Offline\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const streamId = `sse-${Math.random().toString(36).slice(2)}`;
        wsStreams.set(streamId, ws);
        const after = url.searchParams.get('after');
        const targetPath = after ? `/events/stream?after=${after}` : '/events/stream';
        hostWs!.send(
          encodeTunnelFrame({
            type: 'stream_open',
            streamId,
            clientId: 'user-1',
            kind: 'sse',
            method: 'GET',
            path: targetPath,
          }),
        );
        ws.on('close', () => {
          wsStreams.delete(streamId);
          if (hostWs && hostWs.readyState === WebSocket.OPEN) {
            hostWs.send(encodeTunnelFrame({ type: 'stream_cancel', streamId }));
          }
        });
      });
      return;
    }

    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
  });

  return {
    async listen(): Promise<number> {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
      });
    },
    revokeHost(): void {
      revoked = true;
      hostWs?.close(TUNNEL_CLOSE_FORBIDDEN, 'revoked');
    },
    dropAllClients(): void {
      for (const cws of [...wsStreams.values()]) {
        cws.close(1012, 'simulated network drop');
      }
    },
    async close(): Promise<void> {
      hostWs?.terminate();
      for (const cws of wsStreams.values()) cws.terminate();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function wsAdapter(url: string, protocols: string[]): StreamSocketLike {
  const ws = new WebSocket(url, protocols);
  return {
    get readyState() {
      return ws.readyState;
    },
    close(code?: number, reason?: string) {
      ws.close(code, reason);
    },
    addEventListener(type: string, listener: (arg?: unknown) => void) {
      if (type === 'open') ws.on('open', () => listener());
      else if (type === 'message') ws.on('message', (data) => listener({ data: data.toString() }));
      else if (type === 'error') ws.on('error', (err) => listener(err));
      else if (type === 'close')
        ws.on('close', (code, reason) => listener({ code, reason: reason.toString() }));
    },
  } as StreamSocketLike;
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`waitFor timed out after ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

test('EventLog persists WAL, replays pages losslessly, and compacts old entries', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-evlog-'));
  try {
    const walPath = path.join(dir, 'events.jsonl');
    const log = new HostEventLog({ walPath, maxEntries: 100 });
    for (let i = 0; i < 120; i++) {
      log.append({ kind: 'workspaces_changed' });
    }
    assert.deepEqual(log.bounds(), { min: 21, max: 120 });
    const page = log.replayPage(115, 3, 120);
    assert.deepEqual(
      page.events.map((e) => e.seq),
      [116, 117, 118],
    );
    assert.equal(page.done, false);

    // Reload from WAL preserves nextSeq monotonicity
    const reloaded = new HostEventLog({ walPath, maxEntries: 100 });
    assert.deepEqual(reloaded.bounds(), { min: 21, max: 120 });
    const next = reloaded.append({ kind: 'workspaces_changed' });
    assert.equal(next.seq, 121);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Full End-to-End RC E2E Test: HostDaemon + /v2/ Tunnel + 2 Simultaneous Clients + Approvals + Steer + Interrupt + Replay + FS/Git + Offline Fallback', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'constructive-rc-e2e-'));
  const repoDir = path.join(tmpDir, 'demo-repo');
  const outsideFile = path.join(tmpDir, 'secret-outside.txt');
  await fs.mkdir(repoDir, { recursive: true });
  await fs.writeFile(outsideFile, 'TOP_SECRET', 'utf8');
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Demo Repo\n', 'utf8');
  await fs.symlink(outsideFile, path.join(repoDir, 'escape-link.txt'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: repoDir });

  const DB_ID = '00000000-0000-4000-8000-000000000001';
  const MACHINE_ID = '00000000-0000-4000-8000-000000000002';

  // Decoupled async Postgres mirror cache (simulates transient DB failure on 1st call!)
  const mirroredSnapshots = new Map<string, HostChatSnapshot>();
  let mirrorCalls = 0;
  const mirror: BackgroundSyncMirror = {
    async onSnapshotChanged(snapshot) {
      mirrorCalls++;
      if (mirrorCalls === 1) throw new Error('simulated postgres hiccup');
      mirroredSnapshots.set(snapshot.chat.id, snapshot);
    },
  };

  let promptCount = 0;
  let releaseSteerTurn: (() => void) | null = null;
  let observedSteered: string[] = [];

  const harness = createScriptedHarness(async ({ prompt, history, steered, signal, callbacks }) => {
    promptCount++;
    if (prompt.includes('RUN_TOOL_AND_PLAN')) {
      callbacks.onThinkingDelta('Planning shell check...');
      callbacks.onToolStart({ id: 'tool-bash-1', name: 'bash', input: { cmd: 'pnpm test' } });
      const bashDecision = await callbacks.requestApproval({
        toolCallId: 'tool-bash-1',
        tool: 'bash',
        title: 'Run pnpm test',
        message: 'Allow running unit tests?',
        input: { cmd: 'pnpm test' },
      });
      callbacks.onToolEnd({
        id: 'tool-bash-1',
        output: bashDecision === 'allow' ? 'ALL_TESTS_GREEN' : 'DENIED',
        isError: bashDecision === 'deny',
      });

      // Desktop-only step-up approval card
      callbacks.onToolStart({ id: 'tool-plan-1', name: 'plan_app', input: { name: 'crm' } });
      const planDecision = await callbacks.requestApproval({
        toolCallId: 'tool-plan-1',
        tool: 'plan_app',
        title: 'Approve build plan',
        message: 'Requires Desktop password confirmation',
        desktopOnly: true,
      });
      callbacks.onToolEnd({
        id: 'tool-plan-1',
        output: planDecision,
        isError: planDecision === 'deny',
      });

      const finalText = `MultiLineOK(lines=${prompt.split('\n').length},bash=${bashDecision},plan=${planDecision})`;
      callbacks.onTextDelta(finalText.slice(0, 15));
      callbacks.onTextDelta(finalText.slice(15));
      return { finalText, finalThinking: 'Planning shell check...' };
    }

    if (prompt === 'LONG_STEER_AND_INTERRUPT') {
      callbacks.onTextDelta('Working on long task...');
      await new Promise<void>((resolve) => {
        releaseSteerTurn = resolve;
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
      observedSteered = [...steered];
      return {
        finalText: signal.aborted ? 'Partial before stop' : `Finished with steers=${steered.join('|')}`,
      };
    }

    const reply = `HistoryCount=${history.length};Prompt=${prompt}`;
    callbacks.onTextDelta(reply);
    return { finalText: reply };
  });

  const engine = new HostEngine({
    defaultPermissionMode: 'ask',
    hostId: MACHINE_ID,
    kind: 'desktop',
    hostname: 'dev-laptop',
    stateDir: path.join(tmpDir, 'daemon-state'),
    harness,
    initialWorkspaces: [{ id: 'ws-demo', name: 'demo-repo', cwd: repoDir }],
    mirror,
  });

  const httpServer = await startHostHttpServer({
    controller: engine,
    authorizeRemoteClient: (clientId) => clientId === 'user-1',
  });
  const relay = startLocalV2Relay({
    validHostToken: 'enroll-secret-xyz',
    validClientToken: 'api-key-long-lived',
    databaseId: DB_ID,
    machineId: MACHINE_ID,
  });
  const relayPort = await relay.listen();
  const relayHttp = `http://127.0.0.1:${relayPort}`;

  const transport = new ConstructiveTunnelTransport({
    relayUrl: relayHttp,
    databaseId: DB_ID,
    machineId: MACHINE_ID,
    enrollmentToken: 'enroll-secret-xyz',
    daemonBaseUrl: httpServer.baseUrl,
    daemonToken: httpServer.token,
    getFacts: () => engine.getFacts(),
    reconnectInitialMs: 40,
    reconnectMaxMs: 200,
  });

  const clientDesktopB = new RemoteHostBridge({
    relayUrl: relayHttp,
    databaseId: DB_ID,
    machineId: MACHINE_ID,
    label: 'Dev laptop',
    getBearer: () => 'api-key-long-lived',
    createWebSocket: wsAdapter,
    reconnectInitialMs: 40,
    reconnectMaxMs: 200,
  });

  const clientPhone = new RemoteHostBridge({
    relayUrl: relayHttp,
    databaseId: DB_ID,
    machineId: MACHINE_ID,
    label: 'Dev laptop',
    getBearer: () => 'api-key-long-lived',
    createWebSocket: wsAdapter,
    reconnectInitialMs: 40,
    reconnectMaxMs: 200,
    offlineReader: {
      async getChatSnapshot(chatId) {
        return mirroredSnapshots.get(chatId) ?? null;
      },
      async getOverview(): Promise<HostOverview | null> {
        return {
          hostId: MACHINE_ID,
          facts: await engine.getFacts(),
          workspaces: await engine.listWorkspaces(),
          chats: [...mirroredSnapshots.values()].map((s) => s.chat),
          pendingApprovals: [],
          lastSeq: 0,
          activeTurns: 0,
        };
      },
    },
  });

  try {
    transport.start();
    await waitFor(() => transport.status === 'online');

    // Connect TWO simultaneous remote clients (Desktop B + Phone Web/PWA)
    const eventsB: HostEvent[] = [];
    const eventsPhone: HostEvent[] = [];
    clientDesktopB.onEvent((e) => eventsB.push(e));
    clientPhone.onEvent((e) => eventsPhone.push(e));
    clientDesktopB.connect();
    clientPhone.connect();
    await waitFor(
      () =>
        clientDesktopB.connectionState.status === 'connected' &&
        clientPhone.connectionState.status === 'connected',
    );

    // 1. Verify status shows 2 simultaneous viewers + advertised workspaces
    const status = await clientPhone.getStatus();
    assert.equal(status.online, true);
    assert.equal(status.viewerCount, 2);
    assert.equal(status.facts?.hostname, 'dev-laptop');
    assert.equal(status.facts?.workspaces[0]?.name, 'demo-repo');

    // 2. Start a chat locally on MacBook Host Daemon (World A == World B!)
    const chat = await engine.createChat({ workspaceId: 'ws-demo', title: 'rc Session' });
    let snapPhone = (await clientPhone.getChatSnapshot(chat.id))!;
    assert.ok(snapPhone);
    clientPhone.onEvent((e) => {
      snapPhone = applyHostEventToSnapshot(snapPhone, e);
    });

    // 3. Send a MULTI-LINE prompt from Phone -> executes as ONE single turn!
    const multiLine = 'RUN_TOOL_AND_PLAN\nSecond line of prompt\nThird line of prompt';
    await clientPhone.prompt(chat.id, { text: multiLine });

    // Wait for bash approval to arrive on BOTH Desktop B and Phone
    await waitFor(() => snapPhone.pendingApprovals.some((a) => a.tool === 'bash'));
    assert.ok(
      eventsB.some((e) => e.payload.kind === 'approval_requested' && e.payload.approval.tool === 'bash'),
    );
    const bashApproval = snapPhone.pendingApprovals.find((a) => a.tool === 'bash')!;

    // 4. Approve bash from Phone -> measure fast-path latency (< 250ms!) & idempotent 2nd click
    const t0 = Date.now();
    const res1 = await clientPhone.resolveApproval(bashApproval.id, 'allow');
    const approvalMs = Date.now() - t0;
    assert.equal(res1.resolved, true);
    assert.ok(approvalMs < 250, `expected <250ms approval, got ${approvalMs}ms`);
    const resDup = await clientDesktopB.resolveApproval(bashApproval.id, 'allow');
    assert.equal(resDup.resolved, false);
    assert.match(resDup.reason ?? '', /already_resolved:allow/);

    // 5. Desktop-only card (`plan_app`) is REFUSED from remote Phone, SUCCEEDS locally on Host!
    await waitFor(() => snapPhone.pendingApprovals.some((a) => a.tool === 'plan_app'));
    const planApproval = snapPhone.pendingApprovals.find((a) => a.tool === 'plan_app')!;
    assert.equal(planApproval.desktopOnly, true);
    const remoteAttempt = await clientPhone.resolveApproval(planApproval.id, 'allow');
    assert.equal(remoteAttempt.resolved, false);
    assert.match(remoteAttempt.reason ?? '', /desktop_only/);

    const localAttempt = await engine.resolveApproval(planApproval.id, 'allow', { isRemote: false });
    assert.equal(localAttempt.resolved, true);

    // Wait for turn 1 to finish
    await waitFor(() => snapPhone.chat.status === 'idle' && snapPhone.messages.length === 2);
    assert.equal(promptCount, 1, '3-line prompt must execute as 1 single turn, not 3!');
    assert.equal(snapPhone.messages[1].text, 'MultiLineOK(lines=3,bash=allow,plan=allow)');

    // 6. Simulate Phone lock + mid-turn network drop + lossless `?after=<seq>` replay!
    const seqBeforeDrop = clientPhone.lastSeq;
    assert.ok(seqBeforeDrop > 0);
    clientPhone.setHidden(true);
    relay.dropAllClients();
    await waitFor(() => clientPhone.connectionState.status === 'offline');

    // Emit a new prompt while Phone is disconnected
    await clientDesktopB.prompt(chat.id, { text: 'Missed while phone locked' });
    await waitFor(
      () =>
        eventsB.filter((e) => e.payload.kind === 'turn_end').length >= 2,
    );

    // Unlock Phone -> wake() reconnects with `?after=seqBeforeDrop` and catches up losslessly!
    const beforeWakeCount = eventsPhone.length;
    clientPhone.setHidden(false);
    await waitFor(
      () =>
        clientPhone.connectionState.status === 'connected' &&
        snapPhone.messages.some((m) => m.text.includes('Missed while phone locked')),
    );
    assert.ok(eventsPhone.length > beforeWakeCount);
    // Assert zero duplicate seq numbers received on Phone!
    const durableSeqs = eventsPhone.filter((e) => e.seq > 0).map((e) => e.seq);
    assert.equal(new Set(durableSeqs).size, durableSeqs.length, 'must have zero duplicate replayed events');

    // 7. Live mid-turn steer + cooperative interrupt preserving conversation memory!
    await clientPhone.prompt(chat.id, { text: 'LONG_STEER_AND_INTERRUPT' });
    await waitFor(() => releaseSteerTurn !== null);
    const steerRes = await clientPhone.steer(chat.id, 'Focus on TypeScript types');
    assert.equal(steerRes.steered, true);
    const stopRes = await clientPhone.interrupt(chat.id);
    assert.equal(stopRes.stopped, true);
    await waitFor(() => snapPhone.chat.status === 'idle' && snapPhone.activeTurnId === null);
    assert.deepEqual(observedSteered, ['Focus on TypeScript types']);

    // Follow-up prompt proves harness kept in-memory history across cooperative interrupt!
    await clientPhone.prompt(chat.id, { text: 'Follow-up after stop' });
    await waitFor(() =>
      snapPhone.messages.some((m) => m.text.includes('Follow-up after stop') && m.role === 'assistant'),
    );
    const followUpReply = snapPhone.messages.find(
      (m) => m.role === 'assistant' && m.text.includes('Follow-up after stop'),
    )!;
    assert.match(followUpReply.text, /HistoryCount=6/);

    // 8. Remote FS & Git parity + symlink-jail enforcement
    const rootFiles = await clientPhone.fsList('ws-demo', '');
    assert.ok(rootFiles.some((f) => f.name === 'README.md'));
    await clientPhone.fsWrite('ws-demo', 'hello.ts', 'export const x = 42;\n');
    const readBack = await clientPhone.fsRead('ws-demo', 'hello.ts');
    assert.equal(readBack.content, 'export const x = 42;\n');
    const gitSt = await clientPhone.gitStatus('ws-demo');
    assert.equal(gitSt.dirty, true);
    assert.ok(gitSt.entries.some((e) => e.path === 'hello.ts'));
    await clientPhone.gitStage('ws-demo', ['hello.ts']);
    const stagedDiff = await clientPhone.gitDiff('ws-demo', 'hello.ts', true);
    assert.match(stagedDiff.diff, /export const x = 42;/);
    const committed = await clientPhone.gitCommit('ws-demo', 'feat: remote commit at rc');
    assert.ok(committed.sha.length >= 7);

    // Path traversal & symlink escape MUST be rejected with 403!
    await assert.rejects(() => clientPhone.fsRead('ws-demo', '../secret-outside.txt'), { status: 403, code: 'path_refused' });
    await assert.rejects(() => clientPhone.fsRead('ws-demo', 'escape-link.txt'), { status: 403 });

    // 9. Verify Host A & Phone transcripts match byte-for-byte!
    const hostFinal = (await engine.getChatSnapshot(chat.id))!;
    assert.deepEqual(
      snapPhone.messages.map((m) => ({ id: m.id, role: m.role, text: m.text })),
      hostFinal.messages.map((m) => ({ id: m.id, role: m.role, text: m.text })),
    );

    // 10. Offline fallback: stop MacBook tunnel -> Phone reads synced Postgres mirror!
    await waitFor(() => mirroredSnapshots.has(chat.id));
    await transport.stop();
    await waitFor(() => clientPhone.connectionState.status === 'offline');
    const offlineSnap = await clientPhone.getChatSnapshot(chat.id);
    assert.ok(offlineSnap);
    assert.equal(offlineSnap!.messages.length, hostFinal.messages.length);

    // 11. Anti-flap 4409 replacement & 4003 revocation
    const transport2 = new ConstructiveTunnelTransport({
      relayUrl: relayHttp,
      databaseId: DB_ID,
      machineId: MACHINE_ID,
      enrollmentToken: 'enroll-secret-xyz',
      daemonBaseUrl: httpServer.baseUrl,
      daemonToken: httpServer.token,
      getFacts: () => engine.getFacts(),
      reconnectInitialMs: 40,
      reconnectMaxMs: 200,
    });
    transport.start();
    await waitFor(() => transport.status === 'online');
    transport2.start();
    await waitFor(() => transport.status === 'replaced' && transport2.status === 'online');
    relay.revokeHost();
    await waitFor(() => transport2.status === 'revoked');
    await transport2.stop();
  } finally {
    clientDesktopB.dispose();
    clientPhone.dispose();
    await transport.stop();
    await httpServer.close();
    await engine.dispose();
    await relay.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HostHttpServer authorizeRemoteClient blocks non-owner remote callers on all daemon routes', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'constructive-rc-owner-'));
  const stateDir = path.join(tmpDir, 'state');
  const engine = new HostEngine({
    hostId: 'owner-guard-host',
    kind: 'desktop',
    stateDir,
    harness: createScriptedHarness(async () => ({ finalText: 'ok' })),
  });
  const server = await startHostHttpServer({
    controller: engine,
    authorizeRemoteClient: (clientId) => clientId === 'owner-1',
  });
  try {
    const auth = { authorization: `Bearer ${server.token}` };
    // Local (non-remote) call succeeds
    const localRes = await fetch(`${server.baseUrl}/workspaces`, { headers: auth });
    assert.equal(localRes.status, 200);

    // Remote non-owner gets 403 owner_only
    const nonOwnerRes = await fetch(`${server.baseUrl}/workspaces`, {
      headers: { ...auth, 'x-constructive-remote': '1', 'x-constructive-client-id': 'admin-2' },
    });
    assert.equal(nonOwnerRes.status, 403);
    assert.equal(((await nonOwnerRes.json()) as { code?: string }).code, 'owner_only');

    // Remote owner gets 200
    const ownerRes = await fetch(`${server.baseUrl}/workspaces`, {
      headers: { ...auth, 'x-constructive-remote': '1', 'x-constructive-client-id': 'owner-1' },
    });
    assert.equal(ownerRes.status, 200);
  } finally {
    await server.close();
    await engine.dispose();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

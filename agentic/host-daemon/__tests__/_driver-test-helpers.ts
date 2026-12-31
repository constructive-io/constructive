// Shared test helpers for harness driver tests.

import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import type { ExternalSessionRef, ModelInfo } from '../src/contracts.js';
import {
  harnessDisplayName,
  type HarnessId,
  harnessProviderId,
} from '../src/contracts.js';
import type {
  AgentDriver,
  AgentDriverSession,
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverContextUsage,
  DriverSessionOptions,
  DriverTurnCallbacks,
  DriverTurnInput,
  DriverTurnResult,
  DriverUsage,
  GuardEvaluation,
  TranscriptHandoff,
} from '../src/drivers/types.js';

export type RecordedTurnCallbacks = {
  callbacks: DriverTurnCallbacks;
  textDeltas: string[];
  thinkingDeltas: string[];
  toolStarts: Array<{ id: string; name: string; input: unknown }>;
  toolUpdates: Array<{ id: string; name: string; partialResult: unknown }>;
  toolEnds: Array<{
    id: string;
    name?: string;
    output: unknown;
    details?: unknown;
    isError?: boolean;
    diff?: string;
  }>;
  diffs: Array<{ path?: string; unifiedDiff: string }>;
  usages: DriverUsage[];
  contextUsages: DriverContextUsage[];
  sessionRefs: ExternalSessionRef[];
  approvals: DriverApprovalRequest[];
};

export function createRecordedCallbacks(
  overrides: Partial<DriverTurnCallbacks> = {},
): RecordedTurnCallbacks {
  const rec: Omit<RecordedTurnCallbacks, 'callbacks'> = {
    textDeltas: [],
    thinkingDeltas: [],
    toolStarts: [],
    toolUpdates: [],
    toolEnds: [],
    diffs: [],
    usages: [],
    contextUsages: [],
    sessionRefs: [],
    approvals: [],
  };
  const callbacks: DriverTurnCallbacks = {
    onTextDelta: (d) => (rec.textDeltas.push(d), overrides.onTextDelta?.(d)),
    onThinkingDelta: (d) => (rec.thinkingDeltas.push(d), overrides.onThinkingDelta?.(d)),
    onToolStart: (t) => (rec.toolStarts.push(t), overrides.onToolStart?.(t)),
    onToolUpdate: (u) => (rec.toolUpdates.push(u), overrides.onToolUpdate?.(u)),
    onToolEnd: (r) => (rec.toolEnds.push(r), overrides.onToolEnd?.(r)),
    onDiff: (d) => (rec.diffs.push(d), overrides.onDiff?.(d)),
    onUsage: (u) => (rec.usages.push(u), overrides.onUsage?.(u)),
    onContextUsage: (u) => (rec.contextUsages.push(u), overrides.onContextUsage?.(u)),
    onSessionRef: (r) => (rec.sessionRefs.push(r), overrides.onSessionRef?.(r)),
    requestApproval: async (req) => {
      rec.approvals.push(req);
      return overrides.requestApproval
        ? overrides.requestApproval(req)
        : ({ approved: true, scope: 'once' } satisfies DriverApprovalDecision);
    },
  };
  return { callbacks, ...rec };
}

let turnSeq = 1;

export async function runRecordedTurn(
  session: AgentDriverSession,
  prompt: string,
  options: {
    turnId?: string;
    images?: DriverTurnInput['images'];
    signal?: AbortSignal;
    callbacks?: Partial<DriverTurnCallbacks>;
  } = {},
): Promise<{ result: DriverTurnResult; rec: RecordedTurnCallbacks }> {
  const rec = createRecordedCallbacks(options.callbacks);
  const result = await session.runTurn({
    turnId: options.turnId ?? `turn-${turnSeq++}`,
    prompt,
    ...(options.images ? { images: options.images } : {}),
    signal: options.signal ?? new AbortController().signal,
    callbacks: rec.callbacks,
  });
  return { result, rec };
}

export async function withDriverSession<T>(
  driver: AgentDriver,
  sessionOpts: DriverSessionOptions,
  fn: (session: AgentDriverSession, driver: AgentDriver) => Promise<T>,
  disposeDriver = true,
): Promise<T> {
  try {
    const session = await driver.createSession(sessionOpts);
    try {
      return await fn(session, driver);
    } finally {
      await session.dispose();
    }
  } finally {
    if (disposeDriver) await driver.dispose?.();
  }
}

export async function withTempDir<T>(
  prefix: string,
  fn: (dir: string) => T | Promise<T>,
): Promise<T> {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const modelIds = (models: readonly ModelInfo[]) => models.map((m) => m.id);

export function makeTestModel(
  harness: HarnessId,
  id: string,
  overrides: Partial<ModelInfo> = {},
): ModelInfo {
  const contextWindow =
    harness === 'antigravity' ? 1_000_000 : harness === 'codex' ? 400_000 : 200_000;
  return {
    provider: harnessProviderId(harness),
    id,
    name: overrides.name ?? id,
    harness,
    harnessName: harnessDisplayName(harness),
    supportsImages: true,
    contextWindow,
    ...overrides,
  };
}

export const makeTestHandoff = (
  fromHarness: HarnessId,
  summaryText: string,
  messages: TranscriptHandoff['messages'] = [],
): TranscriptHandoff => ({
  fromHarness,
  summaryText,
  messages,
  chars: summaryText.length,
  truncated: false,
});

export const denyGuard = (
  ruleId: string,
  reason: string,
  message = reason,
  filePath?: string,
): GuardEvaluation => ({
  decision: 'deny',
  reason,
  violation: {
    ruleId,
    category: 'hard-deny',
    message,
    ...(filePath !== undefined ? { path: filePath } : {}),
  },
});

// Fake ChildProcess harnesses for stdio JSON-RPC and CLI spawn tests

function createFakeChildBase(onKill: (signal?: NodeJS.Signals | number) => boolean) {
  const emitter = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let exitCode: number | null = null;
  let signalCode: NodeJS.Signals | null = null;
  const child = Object.assign(emitter, {
    stdin,
    stdout,
    stderr,
    pid: undefined,
    kill: onKill,
  }) as unknown as ChildProcess;
  Object.defineProperties(child, {
    exitCode: { get: () => exitCode, enumerable: true },
    signalCode: { get: () => signalCode, enumerable: true },
  });
  return {
    emitter,
    stdin,
    stdout,
    stderr,
    child,
    setStatus: (code: number | null, signal: NodeJS.Signals | null = null) => {
      exitCode = code;
      signalCode = signal;
    },
  };
}

export function createFakeChildProcess() {
  const stdinChunks: string[] = [];
  const killSignals: Array<string | number | undefined> = [];
  const base = createFakeChildBase((signal) => {
    killSignals.push(signal);
    if (typeof signal === 'string') base.setStatus(null, signal);
    return true;
  });
  base.stdin.on('data', (chunk: Buffer | string) =>
    stdinChunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8')),
  );
  return {
    child: base.child,
    stdinChunks,
    stdinEnded: () => base.stdin.writableEnded,
    killSignals,
    stdout: base.stdout,
    stderr: base.stderr,
    emitClose: (code: number | null = 0) => {
      base.setStatus(code, null);
      base.emitter.emit('exit', code, null);
      base.emitter.emit('close', code, null);
    },
  };
}

export type RpcWireFrame = {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
};

export type InProcessRpcContext = {
  send(frame: Record<string, unknown>): void;
  sendResult(id: string | number, result: unknown): void;
  sendError(id: string | number, code: number, message: string, data?: unknown): void;
  notify(method: string, params?: unknown): void;
  requestClient<T = unknown>(method: string, params?: unknown): Promise<T>;
  writeStderr(text: string): void;
  exit(code: number | null, signal?: NodeJS.Signals | null): void;
};

export function createInProcessRpcChild(
  onFrame: (frame: RpcWireFrame, ctx: InProcessRpcContext) => void | Promise<void>,
  options: { headered?: boolean; startServerReqId?: number } = {},
): ChildProcess {
  const headered = options.headered ?? true;
  let exited = false;
  let nextReqId = options.startServerReqId ?? 1000;
  const pending = new Map<
    string | number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void }
  >();

  const emitExit = (code: number | null, signal: NodeJS.Signals | null = null) => {
    if (exited) return;
    exited = true;
    base.setStatus(code, signal);
    base.stdout.end();
    base.stderr.end();
    base.emitter.emit('exit', code, signal);
    base.emitter.emit('close', code, signal);
  };

  const base = createFakeChildBase((signal) => {
    if (exited) return false;
    queueMicrotask(() => emitExit(null, typeof signal === 'string' ? signal : 'SIGTERM'));
    return true;
  });

  const frame = (body: Record<string, unknown>) => (headered ? { jsonrpc: '2.0', ...body } : body);
  const ctx: InProcessRpcContext = {
    send: (f) =>
      void (!exited && !base.stdout.writableEnded && base.stdout.write(`${JSON.stringify(f)}\n`)),
    sendResult: (id, result) => ctx.send(frame({ id, result })),
    sendError: (id, code, message, data) =>
      ctx.send(frame({ id, error: { code, message, ...(data !== undefined ? { data } : {}) } })),
    notify: (method, params) =>
      ctx.send(frame(params !== undefined ? { method, params } : { method })),
    requestClient: <T = unknown>(method: string, params?: unknown) => {
      const id = nextReqId++;
      return new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
        ctx.send(frame(params !== undefined ? { id, method, params } : { id, method }));
      });
    },
    writeStderr: (text) => void (!exited && !base.stderr.writableEnded && base.stderr.write(text)),
    exit: emitExit,
  };

  let lineBuf = '';
  base.stdin.setEncoding('utf8');
  base.stdin.on('data', (chunk: string) => {
    lineBuf += chunk;
    let nl: number;
    while ((nl = lineBuf.indexOf('\n')) !== -1) {
      const line = lineBuf.slice(0, nl).trim();
      lineBuf = lineBuf.slice(nl + 1);
      if (!line) continue;
      let msg: RpcWireFrame;
      try {
        msg = JSON.parse(line) as RpcWireFrame;
      } catch {
        continue;
      }
      if (msg.method === undefined && msg.id !== undefined) {
        const p = pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          if (msg.error !== undefined) p.reject(msg.error);
          else p.resolve(msg.result);
        }
      } else {
        void Promise.resolve(onFrame(msg, ctx)).catch((err: unknown) => {
          if (msg.id !== undefined)
            ctx.sendError(msg.id, -32603, err instanceof Error ? err.message : String(err));
        });
      }
    }
  });
  return base.child;
}

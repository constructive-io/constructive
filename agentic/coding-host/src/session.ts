import { randomUUID } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';

import {
  type AgentEvent,
  type ApprovalDecision,
  LineSplitter,
  MAX_LINE_LENGTH,
  parseApprovalDecisionLine
} from '@constructive-db/machine-protocol';

const MAX_QUEUED_PROMPTS = 16;
const DEFAULT_APPROVAL_TIMEOUT_MS = 5 * 60_000;

interface Approval {
  decision: ApprovalDecision;
  reason?: string;
}

export interface CodingSession {
  id: string;
  prompt(text: string): Promise<void>;
  abort(): Promise<void>;
  close(): Promise<void>;
}

export type CreateCodingSession = (callbacks: {
  emit(event: AgentEvent): void;
  approve(tool: string, input: unknown, reason?: string): Promise<Approval>;
}) => Promise<CodingSession>;

export interface CodingHostOptions {
  createSession: CreateCodingSession;
  stdin: Readable;
  stdout: Writable;
  stderr: Writable;
  signal?: AbortSignal;
  approvalTimeoutMs?: number;
}

function createPendingApprovals(
  emit: (event: AgentEvent) => void,
  timeoutMs: number
) {
  const pending = new Map<string, (answer: Approval) => void>();
  let closed = false;

  return {
    request(tool: string, input: unknown, reason?: string): Promise<Approval> {
      if (closed) {
        return Promise.resolve({ decision: 'deny', reason: 'The host can no longer receive approvals.' });
      }
      return new Promise((resolve) => {
        const requestId = randomUUID();
        const timer = setTimeout(
          () => settle({ decision: 'deny', reason: 'Approval timed out.' }),
          timeoutMs
        );
        const settle = (answer: Approval) => {
          pending.delete(requestId);
          clearTimeout(timer);
          emit({ kind: 'approval_resolved', requestId, ...answer });
          resolve(answer);
        };
        pending.set(requestId, settle);
        emit({ kind: 'approval_requested', requestId, tool, input, reason });
      });
    },
    settle(requestId: string, answer: Approval): void {
      pending.get(requestId)?.(answer);
    },
    close(reason: string): void {
      closed = true;
      for (const settle of pending.values()) settle({ decision: 'deny', reason });
    }
  };
}

export async function runCodingHost(options: CodingHostOptions): Promise<void> {
  const { stdin, stdout, stderr, signal } = options;
  const lines = new LineSplitter();
  const queue: string[] = [];
  let session: CodingSession | undefined;
  let inputEnded = false;
  let stopped = false;
  let inputError: Error | undefined;
  let wake: (() => void) | undefined;
  let aborting: Promise<void> | undefined;

  const emit = (event: AgentEvent) => {
    const serialized = JSON.stringify(event);
    const line = event.kind === 'tool_result' && serialized.length > MAX_LINE_LENGTH
      ? JSON.stringify({ ...event, output: '[Tool output omitted: exceeds the machine protocol line limit.]' })
      : serialized;
    stdout.write(`${line}\n`);
  };
  const report = (message: string) => { stderr.write(`coding-host: ${message}\n`); };

  const approvals = createPendingApprovals(emit, options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    approvals.close('The host was stopped.');
    if (session) {
      aborting = session.abort().catch((error: unknown) => report(String(error)));
    }
    wake?.();
  };

  const accept = (line: string) => {
    if (line.length > MAX_LINE_LENGTH) throw new Error('Input line exceeds the machine protocol limit.');
    if (!line.trim()) return;
    const answer = parseApprovalDecisionLine(line);
    if (answer) {
      approvals.settle(answer.requestId, {
        decision: answer.decision,
        ...(answer.reason === undefined ? {} : { reason: answer.reason })
      });
      return;
    }
    if (queue.length >= MAX_QUEUED_PROMPTS) {
      throw new Error('Too many queued prompts.');
    }
    queue.push(line);
    wake?.();
  };

  const onError = (error: Error) => {
    inputError = error;
    stop();
  };
  const onData = (chunk: string) => {
    if (stopped) return;
    try {
      for (const line of lines.push(chunk)) accept(line);
    } catch (error) {
      onError(error as Error);
    }
  };
  const onEnd = () => {
    try {
      if (!stopped) for (const line of lines.flush()) accept(line);
    } catch (error) {
      onError(error as Error);
    } finally {
      inputEnded = true;
      approvals.close('The approval input closed.');
      wake?.();
    }
  };
  const onClose = () => {
    if (!inputEnded) stop();
  };

  stdin.setEncoding('utf8');
  stdin.on('end', onEnd);
  stdin.on('close', onClose);
  stdin.on('error', onError);
  stdin.on('data', onData);
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted || (stdin.destroyed && !stdin.readableEnded)) stop();
  if (stdin.readableEnded) onEnd();

  try {
    while (!stopped) {
      const next = queue.shift();
      if (next === undefined) {
        if (inputEnded) break;
        await new Promise<void>((resolve) => { wake = resolve; });
        wake = undefined;
        continue;
      }
      if (!session) {
        session = await options.createSession({ emit, approve: approvals.request });
        if (stopped) break;
        emit({ kind: 'session', cliSessionId: session.id });
      }
      try {
        await session.prompt(next);
        if (!stopped) emit({ kind: 'result', ok: true });
      } catch (error) {
        if (!stopped) emit({ kind: 'result', ok: false, summary: String(error) });
      }
    }
    if (inputError) throw inputError;
  } finally {
    stdin.off('data', onData);
    stdin.off('error', onError);
    stdin.off('end', onEnd);
    stdin.off('close', onClose);
    stdin.pause();
    signal?.removeEventListener('abort', stop);
    approvals.close('The host is closing.');
    await aborting;
    await session?.close();
  }
}

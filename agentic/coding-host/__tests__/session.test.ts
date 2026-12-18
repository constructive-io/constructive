import { once } from 'node:events';
import { PassThrough, Writable } from 'node:stream';

import {
  type AgentEvent,
  assertAgentEvent,
  encodeApprovalDecisionLine,
  LineSplitter,
  MAX_LINE_LENGTH
} from '@constructive-db/machine-protocol';

import { type CreateCodingSession, runCodingHost } from '../src';

type ApprovalRequest = Extract<AgentEvent, { kind: 'approval_requested' }>;

function start(createSession: CreateCodingSession, signal?: AbortSignal, approvalTimeoutMs?: number) {
  const stdin = new PassThrough();
  const stderr = new PassThrough();
  const events: AgentEvent[] = [];
  const bus = new PassThrough();
  const stdout = new Writable({
    write(chunk: Buffer, _encoding, done) {
      const event = assertAgentEvent(JSON.parse(chunk.toString()));
      events.push(event);
      bus.emit(event.kind, event);
      done();
    }
  });
  const closed = runCodingHost({ createSession, stdin, stdout, stderr, signal, approvalTimeoutMs });
  return { stdin, events, bus, closed };
}

it('serializes prompts in the same session while routing approval lines to the active turn', async () => {
  const close = jest.fn(async () => {});
  const prompt = jest.fn();
  const createSession: CreateCodingSession = async ({ emit, approve }) => ({
    id: 'pi-session',
    async prompt(text) {
      prompt(text);
      if (text === 'first') {
        const answer = await approve('edit', { path: 'example.ts' });
        emit({ kind: 'text', text: answer.decision });
      } else {
        emit({ kind: 'text', text });
      }
    },
    abort: async () => {},
    close
  });
  const { stdin, events, bus, closed } = start(createSession);
  const asking = once(bus, 'approval_requested');
  stdin.write('fir');
  stdin.write('st\r\nsecond\n');
  const [request] = await asking as [ApprovalRequest];
  expect(prompt.mock.calls).toEqual([['first']]);
  stdin.end(encodeApprovalDecisionLine({
    kind: 'approval_decision',
    requestId: request.requestId,
    decision: 'allow'
  }));
  await closed;
  expect(events).toEqual([
    { kind: 'session', cliSessionId: 'pi-session' },
    { kind: 'approval_requested', requestId: request.requestId, tool: 'edit', input: { path: 'example.ts' } },
    { kind: 'approval_resolved', requestId: request.requestId, decision: 'allow' },
    { kind: 'text', text: 'allow' },
    { kind: 'result', ok: true },
    { kind: 'text', text: 'second' },
    { kind: 'result', ok: true }
  ]);
  expect(close).toHaveBeenCalledTimes(1);
});

it.each(['eof', 'timeout'] as const)('denies a pending approval on %s', async (end) => {
  const resolved = jest.fn();
  const { stdin, events, bus, closed } = start(async ({ approve }) => ({
    id: 'pi-session',
    async prompt() { resolved(await approve('edit', {})); },
    abort: async () => {},
    close: async () => {}
  }), undefined, 50);
  const asking = once(bus, 'approval_requested');
  const settling = once(bus, 'approval_resolved');
  stdin.write('edit\n');
  const [request] = await asking as [ApprovalRequest];
  if (end === 'eof') stdin.end();
  await settling;
  stdin.end();
  await closed;
  const reason = end === 'eof' ? 'The approval input closed.' : 'Approval timed out.';
  expect(resolved).toHaveBeenCalledWith({ decision: 'deny', reason });
  expect(events).toContainEqual({ kind: 'approval_resolved', requestId: request.requestId, decision: 'deny', reason });
  expect(resolved).toHaveBeenCalledTimes(1);
  expect(events.filter(({ kind }) => kind === 'approval_resolved')).toHaveLength(1);
});

it('closes a session created after stop without starting a prompt or requesting approval', async () => {
  const stop = new AbortController();
  let onCreating: () => void;
  const creating = new Promise<void>((resolve) => { onCreating = resolve; });
  let finishCreation: () => void;
  const creation = new Promise<void>((resolve) => { finishCreation = resolve; });
  const prompt = jest.fn(async () => {});
  const close = jest.fn(async () => {});
  const approval = jest.fn();
  const { stdin, events, closed } = start(async ({ approve }) => {
    onCreating();
    await creation;
    approval(await approve('edit', {}));
    return { id: 'pi-session', prompt, abort: async () => {}, close };
  }, stop.signal);

  stdin.write('first\nsecond\n');
  await creating;
  stop.abort();
  finishCreation();
  await closed;

  expect(approval).toHaveBeenCalledWith({
    decision: 'deny',
    reason: 'The host can no longer receive approvals.'
  });
  expect(prompt).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(1);
  expect(events).toEqual([]);
});

it('aborts the active turn, drops queued prompts, and disposes the session when stopped', async () => {
  const stop = new AbortController();
  const close = jest.fn(async () => {});
  const abort = jest.fn(async () => {});
  const prompt = jest.fn();
  const { stdin, events, bus, closed } = start(async ({ approve }) => ({
    id: 'pi-session',
    async prompt(text) {
      prompt(text);
      await approve('edit', {});
    },
    abort,
    close
  }), stop.signal);
  const asking = once(bus, 'approval_requested');
  stdin.write('first\nsecond\n');
  await asking;
  stop.abort();
  await closed;
  expect(prompt.mock.calls).toEqual([['first']]);
  expect(abort).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(events.at(-1)).toMatchObject({ kind: 'approval_resolved', decision: 'deny' });
});

it('reports a failed turn and still handles the next queued prompt', async () => {
  const { stdin, events, closed } = start(async () => ({
    id: 'pi-session',
    async prompt(text) {
      if (text === 'fail') throw new Error('Model unavailable');
    },
    abort: async () => {},
    close: async () => {}
  }));
  stdin.end('fail\nretry');
  await closed;
  expect(events).toEqual([
    { kind: 'session', cliSessionId: 'pi-session' },
    { kind: 'result', ok: false, summary: 'Error: Model unavailable' },
    { kind: 'result', ok: true }
  ]);
});

it('keeps a large image tool result within the machine protocol line limit', async () => {
  const output = {
    content: [{ type: 'image', mimeType: 'image/png', data: Buffer.alloc(800 * 1024).toString('base64') }]
  };
  const { stdin, events, closed } = start(async ({ emit }) => ({
    id: 'pi-session',
    async prompt() { emit({ kind: 'tool_result', id: 'read-image', output, isError: false }); },
    abort: async () => {},
    close: async () => {}
  }));
  stdin.end('read image\n');
  await closed;
  expect(JSON.stringify(output).length).toBeGreaterThan(MAX_LINE_LENGTH);
  const result = events.find(event => event.kind === 'tool_result');
  expect(result).toEqual({
    kind: 'tool_result',
    id: 'read-image',
    output: '[Tool output omitted: exceeds the machine protocol line limit.]',
    isError: false
  });
  const line = JSON.stringify(result);
  const decoder = new LineSplitter();
  expect(decoder.push(line)).toEqual([]);
  expect(decoder.push('\n')).toEqual([line]);
});

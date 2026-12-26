import {
  type AgentEvent,
  assertAgentEvent,
  encodeApprovalDecisionLine,
  LineSplitter,
  MAX_LINE_LENGTH,
  parseApprovalDecisionLine
} from '../src/agent-stdio';

it('takes every event kind', () => {
  const events: AgentEvent[] = [
    { kind: 'session', cliSessionId: 'cli-1' },
    { kind: 'text', text: 'hello' },
    { kind: 'tool_call', id: 'call-1', name: 'Bash', input: { command: 'pwd' } },
    { kind: 'tool_result', id: 'call-1', output: 'ok', isError: false },
    {
      kind: 'approval_requested',
      requestId: 'request-1',
      tool: 'Bash',
      input: { command: 'pwd' },
      reason: 'needs approval'
    },
    { kind: 'approval_resolved', requestId: 'request-1', decision: 'deny', reason: 'denied' },
    { kind: 'result', ok: true, summary: 'done', usage: { input: 1 }, costUsd: 0.1 }
  ];
  for (const event of events) expect(assertAgentEvent(event)).toEqual(event);
});

it('refuses a malformed event', () => {
  expect(() => assertAgentEvent(null)).toThrow(/not an object/);
  expect(() => assertAgentEvent({ kind: 'unknown' })).toThrow(/unknown agent event kind/);
  expect(() => assertAgentEvent({ kind: 'tool_call', id: 1, name: 'Bash', input: {} })).toThrow(/missing id/);
  expect(() => assertAgentEvent({ kind: 'tool_call', id: 'x' })).toThrow(/tool_call event is missing name/);
  expect(() => assertAgentEvent({ kind: 'approval_resolved', requestId: 'r', decision: 'maybe' })).toThrow(
    /invalid decision/
  );
  expect(() => assertAgentEvent({ kind: 'result', ok: 'true' })).toThrow(/missing ok/);
});

it('encodes and parses approval decision lines', () => {
  const allow = { kind: 'approval_decision' as const, requestId: 'r', decision: 'allow' as const };
  expect(encodeApprovalDecisionLine(allow)).toBe(`${JSON.stringify(allow)}\n`);
  expect(parseApprovalDecisionLine(JSON.stringify(allow))).toEqual(allow);
  expect(
    parseApprovalDecisionLine(
      JSON.stringify({ kind: 'approval_decision', requestId: 'r', decision: 'deny', reason: 'not now' })
    )
  ).toEqual({ kind: 'approval_decision', requestId: 'r', decision: 'deny', reason: 'not now' });

  // Anything that is not a decision is the program's to read: a prompt, an
  // unrelated JSON line, an empty line.
  expect(parseApprovalDecisionLine('hello')).toBeNull();
  expect(parseApprovalDecisionLine('{"kind":"text"}')).toBeNull();
  expect(parseApprovalDecisionLine('')).toBeNull();

  const decision = { kind: 'approval_decision', requestId: 'r', decision: 'allow' };
  expect(() => parseApprovalDecisionLine(JSON.stringify({ ...decision, requestId: undefined }))).toThrow(
    /missing requestId/
  );
  expect(() => parseApprovalDecisionLine(JSON.stringify({ ...decision, decision: 'maybe' }))).toThrow(
    /invalid decision/
  );
  expect(() => parseApprovalDecisionLine(JSON.stringify({ ...decision, decision: undefined }))).toThrow(
    /invalid decision/
  );
  expect(() => parseApprovalDecisionLine(JSON.stringify({ ...decision, reason: {} }))).toThrow(
    /reason must be a string/
  );
});

it('splits lines across chunks and refuses one that never ends', () => {
  const lines = new LineSplitter();
  expect(lines.push('one\r\ntw')).toEqual(['one']);
  expect(lines.push('o\n\nthree')).toEqual(['two', '']);
  expect(lines.flush()).toEqual(['three']);
  expect(lines.flush()).toEqual([]);

  // A line up to the cap is buffered; the byte past it is the fault, and the
  // reader is left empty rather than holding on to what it refused.
  const capped = new LineSplitter(8);
  expect(capped.push('12345678')).toEqual([]);
  expect(() => capped.push('9')).toThrow(/line exceeds 8 characters without a newline/);
  expect(capped.flush()).toEqual([]);
  expect(capped.push('ok\n')).toEqual(['ok']);

  // Complete lines ahead of an oversized tail in one chunk are delivered;
  // the fault is raised by whatever the reader does next.
  const mixed = new LineSplitter(8);
  expect(mixed.push('one\ntwo\n123456789')).toEqual(['one', 'two']);
  expect(() => mixed.push('x\n')).toThrow(/line exceeds 8 characters/);
  expect(mixed.push('x\n')).toEqual(['x']);
  const mixedFlush = new LineSplitter(8);
  expect(mixedFlush.push('one\n123456789')).toEqual(['one']);
  expect(() => mixedFlush.flush()).toThrow(/line exceeds 8 characters/);

  expect(MAX_LINE_LENGTH).toBe(1024 * 1024);
  const wide = new LineSplitter();
  expect(wide.push('x'.repeat(MAX_LINE_LENGTH))).toEqual([]);
  expect(() => wide.push('x')).toThrow(/line exceeds 1048576 characters/);
});

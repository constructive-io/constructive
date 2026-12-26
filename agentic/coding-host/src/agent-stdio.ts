// What `constructive-agent-host` speaks on its pipes:
//
//   stdin  - one prompt per line, and an ApprovalDecisionLine as a JSON line
//            for each question it asked;
//   stdout - AgentEvents as JSON lines;
//   stderr - diagnostics.

export type AgentEvent =
  | { kind: 'session'; cliSessionId: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool_call'; id: string; name: string; input: unknown }
  | { kind: 'tool_result'; id: string; output: unknown; isError?: boolean }
  | {
      kind: 'approval_requested';
      requestId: string;
      tool: string;
      input: unknown;
      reason?: string;
    }
  | {
      kind: 'approval_resolved';
      requestId: string;
      decision: ApprovalDecision;
      reason?: string;
    }
  | { kind: 'result'; ok: boolean; summary?: string; usage?: unknown; costUsd?: number };

const AGENT_EVENT_KINDS: readonly AgentEvent['kind'][] = [
  'session',
  'text',
  'tool_call',
  'tool_result',
  'approval_requested',
  'approval_resolved',
  'result'
];

export type ApprovalDecision = 'allow' | 'deny';

/** The answer to an `approval_requested` event. */
export interface ApprovalDecisionLine {
  kind: 'approval_decision';
  requestId: string;
  decision: ApprovalDecision;
  reason?: string;
}

export function encodeApprovalDecisionLine(line: ApprovalDecisionLine): string {
  return `${JSON.stringify(line)}\n`;
}

/** The decision a stdin line carries, or null when the line is a prompt. */
export function parseApprovalDecisionLine(line: string): ApprovalDecisionLine | null {
  if (!line.startsWith('{')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  if (value.kind !== 'approval_decision') return null;
  if (typeof value.requestId !== 'string' || value.requestId.length === 0) {
    throw new Error('approval_decision line is missing requestId');
  }
  if (value.decision !== 'allow' && value.decision !== 'deny') {
    throw new Error('approval_decision line has invalid decision');
  }
  const reason = value.reason;
  if (reason !== undefined && typeof reason !== 'string') {
    throw new Error('approval_decision line reason must be a string');
  }
  const decoded: ApprovalDecisionLine = {
    kind: 'approval_decision',
    requestId: value.requestId,
    decision: value.decision
  };
  if (typeof reason === 'string') decoded.reason = reason;
  return decoded;
}

/** The longest line a {@link LineSplitter} buffers before giving up on it. */
export const MAX_LINE_LENGTH = 1024 * 1024;

/**
 * Split a stream into the complete lines it has delivered so far. Keeps the
 * unterminated tail for the next chunk; `flush` hands it over at the end. A
 * tail that outgrows `maxLineLength` is dropped and reported, so a program
 * that never writes a newline cannot grow the reader without bound.
 */
export class LineSplitter {
  private tail = '';

  constructor(private readonly maxLineLength = MAX_LINE_LENGTH) {}

  /**
   * Complete lines are delivered before an oversized tail in the same chunk is
   * reported: the failure is raised on the next call instead of losing them.
   */
  private overflowed = false;

  push(chunk: string): string[] {
    this.raiseOverflow();
    this.tail += chunk;
    const lines = this.tail.split('\n');
    this.tail = lines.pop() ?? '';
    if (this.tail.length > this.maxLineLength) {
      this.tail = '';
      this.overflowed = true;
      if (lines.length === 0) this.raiseOverflow();
    }
    return lines.map(stripCarriageReturn);
  }

  private raiseOverflow(): void {
    if (!this.overflowed) return;
    this.overflowed = false;
    throw new Error(`line exceeds ${this.maxLineLength} characters without a newline`);
  }

  flush(): string[] {
    this.raiseOverflow();
    if (!this.tail) return [];
    const line = stripCarriageReturn(this.tail);
    this.tail = '';
    return [line];
  }
}

function stripCarriageReturn(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `value` as an {@link AgentEvent}, or a thrown error naming what is wrong with it. */
export function assertAgentEvent(value: unknown): AgentEvent {
  if (!isPlainObject(value)) {
    throw new Error('agent event is not an object');
  }
  const event = value;
  const kind = event.kind;
  if (typeof kind !== 'string' || !(AGENT_EVENT_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`unknown agent event kind '${String(kind)}'`);
  }
  const requiredString = (field: string): void => {
    if (typeof event[field] !== 'string') {
      throw new Error(`${kind} event is missing ${field}`);
    }
  };
  switch (kind) {
  case 'session':
    requiredString('cliSessionId');
    break;
  case 'text':
    requiredString('text');
    break;
  case 'tool_call':
    requiredString('id');
    requiredString('name');
    break;
  case 'tool_result':
    requiredString('id');
    break;
  case 'approval_requested':
    requiredString('requestId');
    requiredString('tool');
    break;
  case 'approval_resolved':
    requiredString('requestId');
    if (event.decision !== 'allow' && event.decision !== 'deny') {
      throw new Error('approval_resolved event has invalid decision');
    }
    break;
  case 'result':
    if (typeof event.ok !== 'boolean') {
      throw new Error('result event is missing ok');
    }
    break;
  }
  return event as unknown as AgentEvent;
}

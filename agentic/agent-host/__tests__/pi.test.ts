// pi's registry entry: what it hands `piHarness` and how it reads pi's session
// back into AgentEvents. pi itself is a fake module; nothing is spawned.

import { MemoryRunLogStore } from '@agentic-kit/run-log';
import type { AgentEvent } from '@constructive-db/machine-protocol';

import type { HostLanes, PiSessionLike } from '../src';
import { attachPiSession, createPiHostHarness, HOST_HARNESSES, piHostHarness, selectHarness } from '../src';

type Listener = Parameters<PiSessionLike['subscribe']>[0];

function fakeSession(): PiSessionLike & {
  prompts: Array<[string, unknown]>;
  aborts: number;
  fire: Listener;
  } {
  const listeners: Listener[] = [];
  const session = {
    prompts: [] as Array<[string, unknown]>,
    aborts: 0,
    async prompt(text: string, options?: unknown) {
      session.prompts.push([text, options]);
    },
    subscribe(listener: Listener) {
      listeners.push(listener);
    },
    async abort() {
      session.aborts++;
    },
    fire(event: Parameters<Listener>[0]) {
      for (const listener of listeners) listener(event);
    }
  };
  return session;
}

describe('pi registry entry', () => {
  it('is what the shipped registry carries, under piHarness', () => {
    expect(selectHarness(HOST_HARNESSES, undefined)).toEqual({ name: 'pi', harness: piHostHarness });
    expect(piHostHarness.adapter.id).toBe('pi');
  });

  it('composes piHarness start options from the lanes and the machine pi', async () => {
    const pi = { createAgentSession: jest.fn(), DefaultResourceLoader: class {} };
    const harness = createPiHostHarness({ loadPi: async () => pi as never });
    const lanes: HostLanes = {
      runId: 'r1',
      cwd: '/srv/work/repo',
      agentDir: '/home/me/.pi',
      log: { store: new MemoryRunLogStore() },
      gate: {
        policy: { evaluate: () => ({ decision: 'ask' }) } as never,
        approvals: { request: async () => ({ decision: 'deny' }) },
        onDecision: () => {}
      }
    };
    expect(await harness.compose(lanes)).toEqual({
      pi,
      runId: 'r1',
      cwd: '/srv/work/repo',
      agentDir: '/home/me/.pi',
      log: lanes.log,
      gate: lanes.gate
    });
  });

  it('reads pi session events as AgentEvents and steers a prompt into a running turn', async () => {
    const session = fakeSession();
    const host = attachPiSession(session, 'fell back to a smaller model');
    const events: AgentEvent[] = [];
    const warnings: string[] = [];
    host.onEvent(event => events.push(event));
    host.onWarning(message => warnings.push(message));
    expect(warnings).toEqual(['fell back to a smaller model']);

    await host.prompt('hello');
    session.fire({ type: 'agent_start' });
    await host.prompt('and also');
    expect(session.prompts).toEqual([
      ['hello', undefined],
      ['and also', { streamingBehavior: 'followUp' }]
    ]);

    session.fire({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: { command: 'ls' } });
    session.fire({ type: 'tool_execution_end', toolCallId: 'c1', result: 'a\nb', isError: false });
    session.fire({
      type: 'message_end',
      message: { role: 'assistant', content: [{ type: 'text', text: 'two files' }, { type: 'thinking' }] }
    });
    session.fire({ type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: 'x' }] } });
    session.fire({ type: 'auto_retry_start', attempt: 1, maxAttempts: 3, errorMessage: 'overloaded' });
    session.fire({ type: 'agent_end', willRetry: true });
    session.fire({ type: 'agent_end' });
    session.fire({ type: 'something_else' });

    expect(events).toEqual([
      { kind: 'tool_call', id: 'c1', name: 'bash', input: { command: 'ls' } },
      { kind: 'tool_result', id: 'c1', output: 'a\nb' },
      { kind: 'text', text: 'two files' },
      { kind: 'result', ok: true }
    ]);
    expect(warnings[1]).toMatch(/retry 1\/3: overloaded/);

    host.abort();
    expect(session.aborts).toBe(1);
  });

  it('reports a turn pi ended on an error or an abort as a failed result, and the next turn as success', async () => {
    const session = fakeSession();
    const host = attachPiSession(session);
    const events: AgentEvent[] = [];
    host.onEvent(event => events.push(event));

    session.fire({ type: 'agent_start' });
    session.fire({
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'partial' }],
        stopReason: 'error',
        errorMessage: 'provider overloaded'
      }
    });
    session.fire({ type: 'agent_end' });

    session.fire({ type: 'agent_start' });
    session.fire({
      type: 'message_end',
      message: { role: 'assistant', content: [{ type: 'text', text: 'x' }], stopReason: 'aborted' }
    });
    session.fire({ type: 'agent_end' });

    session.fire({ type: 'agent_start' });
    session.fire({
      type: 'message_end',
      message: { role: 'assistant', content: [{ type: 'text', text: 'done' }], stopReason: 'stop' }
    });
    session.fire({ type: 'agent_end' });

    expect(events).toEqual([
      { kind: 'text', text: 'partial' },
      { kind: 'result', ok: false, summary: 'provider overloaded' },
      { kind: 'text', text: 'x' },
      { kind: 'result', ok: false, summary: 'turn ended: aborted' },
      { kind: 'text', text: 'done' },
      { kind: 'result', ok: true }
    ]);
  });

  it('refuses a session pi opened with no model, naming the credential bootstrap', () => {
    const harness = createPiHostHarness({ loadPi: async () => ({}) as never });
    const run = { session: { ...fakeSession(), model: undefined } } as never;
    expect(() => harness.attach(run)).toThrow(
      /pi has no model to run on because no provider credential is configured on this machine/
    );
    expect(() => harness.attach(run)).toThrow(/pi auth login/);
  });

  it('refuses the unknown placeholder model newer pi uses when no provider is configured', () => {
    const harness = createPiHostHarness({ loadPi: async () => ({}) as never });
    const session = Object.assign(fakeSession(), {
      model: { provider: 'unknown', id: 'unknown' }
    });
    expect(() => harness.attach({ session } as never)).toThrow(/no provider credential/);
  });

  it('attaches a session pi opened with a model', () => {
    const harness = createPiHostHarness({ loadPi: async () => ({}) as never });
    const session = Object.assign(fakeSession(), {
      model: { provider: 'anthropic', id: 'claude-sonnet-4-5' }
    });
    const host = harness.attach({ session } as never);
    expect(typeof host.prompt).toBe('function');
  });
});

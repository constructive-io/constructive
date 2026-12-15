// The host with a fake harness: what it hands the adapter, what it puts on
// its pipes, and what it leaves on the run log. Nothing here knows pi.

import { MemoryRunLogStore, projectToolState } from '@agentic-kit/run-log';
import type { RunSummary } from '@agentic-kit/run-log-client';
import { resolveApproval } from '@agentic-kit/run-log-gate';
import type { AgentEvent } from '@constructive-db/machine-protocol';
import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'fs';
import os from 'os';
import path from 'path';
import { PassThrough } from 'stream';

import type { HostConfig, HostHarnessRegistry, HostRunLog, HostRunState } from '../src';
import { DEFAULT_HOST_CONFIG, defineHostHarness, runAgentHost, stopOnSignals } from '../src';
import type { FakeRun, FakeStart } from './fixtures/fake-harness';
import { fakeHarness } from './fixtures/fake-harness';

interface FakeState extends HostRunState {
  transitions: string[];
  failures: unknown[];
}

function fakeRunLog(
  runId: string,
  adoptError?: Error,
  runningError?: Error
): HostRunLog & { store: MemoryRunLogStore; state: FakeState } {
  const store = new MemoryRunLogStore();
  const transitions: string[] = [];
  const failures: unknown[] = [];
  const state: FakeState = {
    transitions,
    failures,
    async adopt() {
      if (adoptError) throw adoptError;
      transitions.push('adopt');
      return { id: runId, placement: 'local', state: 'idle' } as unknown as RunSummary;
    },
    async running() {
      if (runningError) throw runningError;
      transitions.push('running');
    },
    async idle() {
      transitions.push('idle');
    },
    async failed(error) {
      transitions.push('failed');
      failures.push(error);
    }
  };
  return { store, state };
}

interface Pipes {
  stdin: PassThrough;
  stdout: PassThrough;
  stderr: PassThrough;
  out: string[];
  err: string[];
  events(): AgentEvent[];
}

function pipes(): Pipes {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const out: string[] = [];
  const err: string[] = [];
  stdout.on('data', chunk => out.push(String(chunk)));
  stderr.on('data', chunk => err.push(String(chunk)));
  return {
    stdin,
    stdout,
    stderr,
    out,
    err,
    events: () =>
      out
        .join('')
        .split('\n')
        .filter(line => line.length > 0)
        .map(line => JSON.parse(line) as AgentEvent)
  };
}

const settle = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** Wait for a fake run to have been started, or fail the test. */
async function started<T>(runs: T[]): Promise<T> {
  for (let i = 0; i < 50 && runs.length === 0; i++) await settle();
  if (runs.length === 0) throw new Error('the harness was never started');
  return runs[0];
}

describe('runAgentHost', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'agent-host-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const config: HostConfig = {
    ...DEFAULT_HOST_CONFIG,
    approvals: { timeoutMs: 2_000, onTimeout: 'deny', intervalMs: 5 }
  };

  it('starts the selected harness with the run, the cwd and the log store, and relays prompts and events', async () => {
    const fake = fakeHarness();
    const registry: HostHarnessRegistry = { pi: fake.harness };
    const runId = randomUUID();
    const runLog = fakeRunLog(runId);
    const io = pipes();
    mkdirSync(path.join(root, 'work'));

    const exit = runAgentHost({
      args: { runId, harness: 'pi', cwd: 'work' },
      config,
      registry,
      runLog,
      root,
      io
    });
    const run = await started(fake.runs);
    expect(run.start.lanes.runId).toBe(runId);
    expect(run.start.lanes.cwd).toBe(path.join(realpathSync(root), 'work'));
    expect(run.start.lanes.log.store).toBe(runLog.store);
    expect(runLog.state.transitions).toEqual(['adopt', 'running']);

    io.stdin.write('fix the failing test\n');
    io.stdin.write('\n');
    io.stdin.write('then run it again\n');
    for (let i = 0; i < 50 && run.prompts.length < 2; i++) await settle();
    expect(run.prompts).toEqual(['fix the failing test', 'then run it again']);

    run.emit({ kind: 'text', text: 'done' });
    run.emit({ kind: 'result', ok: true });
    run.warn('a warning');

    io.stdin.end();
    expect(await exit).toBe(0);
    expect(run.aborted).toBe(1);
    expect(run.closed).toBe(true);
    expect(runLog.state.transitions).toEqual(['adopt', 'running', 'idle']);
    expect(io.events()).toEqual([
      { kind: 'text', text: 'done' },
      { kind: 'result', ok: true }
    ]);
    expect(io.err.join('')).toContain('a warning');
    expect(io.err.join('')).toContain(`run ${runId} started on pi`);
  });

  it('picks the default harness when none is named and refuses one the host does not carry', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const args = { runId };
    const common = { config, runLog: fakeRunLog(runId), root, io: pipes() };

    await expect(
      runAgentHost({ ...common, args: { runId, harness: 'agentic' }, registry: { pi: fake.harness } })
    ).rejects.toThrow(/"agentic" harness, which this host does not carry — it runs pi/);
    await expect(
      runAgentHost({ ...common, args: { runId, harness: 'nope' }, registry: { pi: fake.harness } })
    ).rejects.toThrow(/"nope" harness/);
    expect(fake.runs).toHaveLength(0);

    const io = pipes();
    const exit = runAgentHost({ ...common, io, args, registry: { pi: fake.harness } });
    await started(fake.runs);
    io.stdin.end();
    expect(await exit).toBe(0);
  });

  it('runs a sibling harness from one more registry entry', async () => {
    const pi = fakeHarness('pi');
    const other = fakeHarness('agentic');
    const registry: HostHarnessRegistry = { pi: pi.harness, agentic: other.harness };
    const runId = randomUUID();
    const io = pipes();
    const exit = runAgentHost({
      args: { runId, harness: 'agentic' },
      config,
      registry,
      runLog: fakeRunLog(runId),
      root,
      io
    });
    await started(other.runs);
    expect(pi.runs).toHaveLength(0);
    io.stdin.end();
    expect(await exit).toBe(0);
  });

  it('refuses a cwd outside the directory it was started in', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    await expect(
      runAgentHost({
        args: { runId, cwd: '../elsewhere' },
        config,
        registry: { pi: fake.harness },
        runLog: fakeRunLog(runId),
        root,
        io: pipes()
      })
    ).rejects.toThrow(/outside the working directory/);
    expect(fake.runs).toHaveLength(0);
  });

  it('refuses a run it cannot adopt before starting anything', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const runLog = fakeRunLog(runId, new Error("run has placement 'cloud'"));
    await expect(
      runAgentHost({
        args: { runId },
        config,
        registry: { pi: fake.harness },
        runLog,
        root,
        io: pipes()
      })
    ).rejects.toThrow(/placement 'cloud'/);
    expect(fake.runs).toHaveLength(0);
    expect(runLog.state.transitions).toEqual([]);
  });

  it('marks the run failed and exits 1 when the harness does not start', async () => {
    const fake = fakeHarness();
    fake.startError = new Error('no model configured');
    const runId = randomUUID();
    const runLog = fakeRunLog(runId);
    const io = pipes();
    expect(
      await runAgentHost({
        args: { runId },
        config,
        registry: { pi: fake.harness },
        runLog,
        root,
        io
      })
    ).toBe(1);
    expect(runLog.state.transitions).toEqual(['adopt', 'failed']);
    expect((runLog.state.failures[0] as Error).message).toBe('no model configured');
    expect(io.err.join('')).toContain('pi did not start: no model configured');
    expect(io.events()).toEqual([]);
  });

  it('closes the started run and marks it failed when the harness refuses it at attach', async () => {
    const fake = fakeHarness();
    const refusing = defineHostHarness<FakeStart, FakeRun>({
      adapter: fake.adapter,
      compose: async lanes => ({ lanes }),
      attach() {
        throw new Error('pi has no model to run on because no provider credential is configured');
      }
    });
    const runId = randomUUID();
    const runLog = fakeRunLog(runId);
    const io = pipes();
    expect(
      await runAgentHost({
        args: { runId },
        config,
        registry: { pi: refusing },
        runLog,
        root,
        io
      })
    ).toBe(1);
    expect(fake.runs).toHaveLength(1);
    expect(fake.runs[0].closed).toBe(true);
    expect(runLog.state.transitions).toEqual(['adopt', 'failed']);
    expect(io.err.join('')).toContain('pi did not start: pi has no model to run on');
    expect(io.events()).toEqual([]);
  });

  it('takes a started harness down again when the run cannot be marked running', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const runLog = fakeRunLog(runId, undefined, new Error('gateway unreachable'));
    const io = pipes();
    expect(
      await runAgentHost({
        args: { runId },
        config,
        registry: { pi: fake.harness },
        runLog,
        root,
        io
      })
    ).toBe(1);
    const run = fake.runs[0];
    expect(run.aborted).toBe(1);
    expect(run.closed).toBe(true);
    expect(runLog.state.transitions).toEqual(['adopt', 'failed']);
    expect((runLog.state.failures[0] as Error).message).toBe('gateway unreachable');
    expect(io.err.join('')).toContain("state 'running' not recorded: gateway unreachable");
    expect(io.events()).toEqual([]);
  });

  it('reports a failed turn as a result and keeps the session up for the next one', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const io = pipes();
    const exit = runAgentHost({
      args: { runId },
      config,
      registry: { pi: fake.harness },
      runLog: fakeRunLog(runId),
      root,
      io
    });
    const run = await started(fake.runs);
    run.failNextPrompt = new Error('model unavailable');
    io.stdin.write('first\n');
    io.stdin.write('second\n');
    for (let i = 0; i < 50 && run.prompts.length < 1; i++) await settle();
    expect(run.prompts).toEqual(['second']);
    io.stdin.end();
    expect(await exit).toBe(0);
    expect(io.events()).toEqual([{ kind: 'result', ok: false, summary: 'model unavailable' }]);
    expect(io.err.join('')).toContain('turn failed: model unavailable');
  });

  it('stops on the signal, and a close that fails leaves the run failed and exits 1', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const runLog = fakeRunLog(runId);
    const io = pipes();
    const stop = new AbortController();
    const exit = runAgentHost({
      args: { runId },
      config,
      registry: { pi: fake.harness },
      runLog,
      root,
      io,
      signal: stop.signal
    });
    const run = await started(fake.runs);
    run.close = async () => {
      throw new Error('transcript not flushed');
    };
    stop.abort();
    expect(await exit).toBe(1);
    expect(run.aborted).toBe(1);
    expect(runLog.state.transitions).toEqual(['adopt', 'running', 'failed']);
    expect(io.err.join('')).toContain('close failed: transcript not flushed');
  });

  it('does not dispatch a queued prompt once shutdown has started', async () => {
    const fake = fakeHarness();
    let releaseFirst!: () => void;
    const slow = defineHostHarness<FakeStart, FakeRun>({
      adapter: fake.adapter,
      compose: async lanes => ({ lanes }),
      attach(run) {
        const session = fake.harness.attach(run);
        const held = new Promise<void>(resolve => {
          releaseFirst = resolve;
        });
        return {
          ...session,
          async prompt(text: string) {
            await session.prompt(text);
            if (text === 'first') await held;
          }
        };
      }
    });
    const runId = randomUUID();
    const io = pipes();
    const stop = new AbortController();
    const exit = runAgentHost({
      args: { runId },
      config,
      registry: { pi: slow },
      runLog: fakeRunLog(runId),
      root,
      io,
      signal: stop.signal
    });
    const run = await started(fake.runs);
    io.stdin.write('first\n');
    io.stdin.write('second\n');
    for (let i = 0; i < 50 && run.prompts.length < 1; i++) await settle();
    stop.abort();
    await settle();
    releaseFirst();
    expect(await exit).toBe(0);
    expect(run.prompts).toEqual(['first']);
  });

  it('absorbs a second signal while winding down and still records the terminal state', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const runLog = fakeRunLog(runId);
    const io = pipes();
    const proc = new EventEmitter();
    const exit = runAgentHost({
      args: { runId },
      config,
      registry: { pi: fake.harness },
      runLog,
      root,
      io,
      signal: stopOnSignals(proc)
    });
    const run = await started(fake.runs);
    let release!: () => void;
    run.close = () => new Promise<void>(resolve => {
      release = resolve;
    });
    proc.emit('SIGTERM');
    await settle();
    expect(run.aborted).toBe(1);
    expect(proc.listenerCount('SIGTERM')).toBe(1);
    expect(proc.listenerCount('SIGINT')).toBe(1);
    proc.emit('SIGTERM');
    proc.emit('SIGINT');
    await settle();
    expect(runLog.state.transitions).toEqual(['adopt', 'running']);
    release();
    expect(await exit).toBe(0);
    expect(run.aborted).toBe(1);
    expect(runLog.state.transitions).toEqual(['adopt', 'running', 'idle']);
  });

  it('asks on the run log through the gate lane, reports both ends of the question, and flushes the verdict', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const runLog = fakeRunLog(runId);
    const io = pipes();
    const exit = runAgentHost({
      args: { runId },
      config,
      registry: { pi: fake.harness },
      runLog,
      root,
      io
    });
    const run = await started(fake.runs);
    const { gate } = run.start.lanes;

    // The policy is the host config's: nothing configured means every tool asks.
    const verdict = gate.policy.evaluate({ toolName: 'bash', input: { command: 'rm -rf build' } });
    expect(verdict.decision).toBe('ask');

    const outcome = gate.approvals.request({
      runId,
      toolCallId: 'call-1',
      toolName: 'bash',
      input: { command: 'rm -rf build' },
      reason: 'destructive',
      requestedAt: new Date().toISOString()
    });
    for (let i = 0; i < 50 && runLog.store.snapshot(runId).length === 0; i++) await settle();
    expect(io.events()).toEqual([
      {
        kind: 'approval_requested',
        requestId: 'call-1',
        tool: 'bash',
        input: { command: 'rm -rf build' },
        reason: 'destructive'
      }
    ]);

    await resolveApproval(runLog.store, runId, {
      toolCallId: 'call-1',
      decision: 'approved',
      reason: 'go ahead',
      actorId: 'owner'
    });
    expect(await outcome).toMatchObject({ decision: 'allow', reason: 'go ahead' });
    expect(io.events()[1]).toEqual({
      kind: 'approval_resolved',
      requestId: 'call-1',
      decision: 'allow',
      reason: 'go ahead'
    });

    gate.onDecision({
      runId,
      toolCallId: 'call-1',
      toolName: 'bash',
      input: { command: 'rm -rf build' },
      verdict,
      decision: 'allow',
      reason: 'go ahead',
      decidedAt: new Date().toISOString()
    });
    io.stdin.end();
    expect(await exit).toBe(0);
    const state = projectToolState(runLog.store.snapshot(runId));
    expect(state.pendingApprovals).toEqual([]);
    expect(state.gateDecisions['call-1']).toMatchObject({ decision: 'allow', reason: 'go ahead' });
  });

  it('applies the configured gate rules', async () => {
    const fake = fakeHarness();
    const runId = randomUUID();
    const io = pipes();
    const exit = runAgentHost({
      args: { runId },
      config: {
        ...config,
        gate: {
          rules: [{ tool: 'read', decision: 'allow', reason: 'reads are free' }],
          defaultDecision: 'deny'
        }
      },
      registry: { pi: fake.harness },
      runLog: fakeRunLog(runId),
      root,
      io
    });
    const run = await started(fake.runs);
    const { policy } = run.start.lanes.gate;
    expect(policy.evaluate({ toolName: 'read', input: {} })).toMatchObject({
      decision: 'allow',
      reason: 'reads are free'
    });
    expect(policy.evaluate({ toolName: 'bash', input: {} }).decision).toBe('deny');
    io.stdin.end();
    expect(await exit).toBe(0);
  });
});

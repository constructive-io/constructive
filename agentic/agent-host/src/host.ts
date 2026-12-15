// The host: one run, one harness, driven over pipes. Lines on stdin are
// prompts; structured `AgentEvent`s go out on stdout one JSON document per
// line; anything that is not an event goes to stderr. That is the whole
// contract with whoever spawned it — the machine runner relays those pipes to
// the relay's ledger and knows nothing else — so the run log, the gate and
// the working directory are all attached here, and a harness is a registry
// entry.

import type { AgentEvent } from '@constructive-db/machine-protocol';
import type { EventEmitter } from 'events';
import { createInterface } from 'readline';
import type { Readable, Writable } from 'stream';

import type { HostArgs } from './cli';
import type { HostConfig } from './config';
import { resolveHostCwd } from './cwd';
import { hostGate } from './gate';
import type { HostLanes } from './harness';
import type { HostHarnessRegistry } from './registry';
import { selectHarness } from './registry';
import type { HostRunLog } from './run-log';

export interface HostIo {
  stdin: Readable;
  stdout: Writable;
  stderr: Writable;
}

export interface RunAgentHostOptions {
  args: HostArgs;
  config: HostConfig;
  registry: HostHarnessRegistry;
  runLog: HostRunLog;
  /** The directory the host was started in: the root a `--cwd` may name into. */
  root: string;
  io: HostIo;
  /** Aborted to stop the host (the signal handlers in `run.ts`). */
  signal?: AbortSignal;
}

/** Stop signal for a host: aborted on the first SIGTERM/SIGINT; later signals are no-ops. */
export function stopOnSignals(target: EventEmitter): AbortSignal {
  const stop = new AbortController();
  const onSignal = (): void => {
    if (!stop.signal.aborted) stop.abort();
  };
  target.on('SIGTERM', onSignal);
  target.on('SIGINT', onSignal);
  return stop.signal;
}

/** One event, one line: the shape the runner relays without parsing. */
export function writeEvent(out: Writable, event: AgentEvent): void {
  out.write(`${JSON.stringify(event)}\n`);
}

const describe = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * Run until stdin ends or the signal fires. Resolves to the exit code: 0 when
 * the run was closed and its row left `idle`, 1 when it could not start or
 * could not be closed cleanly — in which case what went wrong is on stderr and,
 * where the log was reachable, on the run row.
 */
export async function runAgentHost(options: RunAgentHostOptions): Promise<number> {
  const { args, config, io, runLog } = options;
  const { runId } = args;
  const note = (message: string): void => {
    io.stderr.write(`agent-host: ${message}\n`);
  };
  const emit = (event: AgentEvent): void => writeEvent(io.stdout, event);

  // Everything before the run is started is a refusal the caller reads on
  // stderr: a harness this host does not carry, a cwd outside the root, a run
  // this credential cannot see. Nothing is written to the log for them.
  const selected = selectHarness(options.registry, args.harness);
  const cwd = resolveHostCwd(options.root, args.cwd);
  try {
    await runLog.state.adopt();
  } catch (err) {
    throw new Error(`agent-host: run ${runId} could not be adopted: ${describe(err)}`, {
      cause: err
    });
  }

  const gate = hostGate({
    store: runLog.store,
    runId,
    gate: config.gate,
    approvals: config.approvals,
    onEvent: emit
  });
  const lanes: HostLanes = {
    runId,
    cwd,
    ...(config.agentDir !== undefined ? { agentDir: config.agentDir } : {}),
    log: { store: runLog.store },
    gate: gate.lane
  };

  let run;
  let session;
  try {
    const start = await selected.harness.compose(lanes);
    run = await selected.harness.adapter.startRun(start);
    // Attach is part of starting: it is where a harness refuses a run that can
    // never serve a prompt (pi with no model credential, say), and that
    // refusal must close the session startRun already opened.
    session = selected.harness.attach(run);
  } catch (err) {
    note(`${selected.name} did not start: ${describe(err)}`);
    if (run !== undefined) {
      try {
        await run.close();
      } catch (closeErr) {
        note(`close failed: ${describe(closeErr)}`);
      }
    }
    try {
      await runLog.state.failed(err);
    } catch (patchErr) {
      note(`run ${runId} state 'failed' not recorded: ${describe(patchErr)}`);
    }
    return 1;
  }
  session.onEvent(emit);
  session.onWarning(note);
  try {
    await runLog.state.running();
  } catch (err) {
    // The harness is up but the row does not say so: take the harness down
    // again rather than leave it running against a row a later host reads as
    // clean.
    note(`run ${runId} state 'running' not recorded: ${describe(err)}`);
    session.abort();
    try {
      await run.close();
    } catch (closeErr) {
      note(`close failed: ${describe(closeErr)}`);
    }
    try {
      await runLog.state.failed(err);
    } catch (patchErr) {
      note(`run ${runId} state 'failed' not recorded: ${describe(patchErr)}`);
    }
    return 1;
  }
  note(`run ${runId} started on ${selected.name} in ${cwd}`);

  // Prompts are turns, taken in order; a turn that fails is reported as a
  // result the client sees, and the session stays up for the next one. Once a
  // stop has begun the queue is dropped rather than drained: the turn in
  // flight is aborted, and starting the next one would hold the close open for
  // work the client already asked to end.
  let turns: Promise<void> = Promise.resolve();
  let stopped = false;
  const prompt = (text: string): void => {
    turns = turns
      .then(() => (stopped ? undefined : session.prompt(text)))
      .catch((err: unknown) => {
        if (stopped) return;
        const message = describe(err);
        note(`turn failed: ${message}`);
        emit({ kind: 'result', ok: false, summary: message });
      });
  };

  await new Promise<void>(resolve => {
    const lines = createInterface({ input: io.stdin, crlfDelay: Infinity });
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      lines.close();
      resolve();
    };
    lines.on('line', line => {
      const text = line.trimEnd();
      if (text.length > 0 && !stopped) prompt(text);
    });
    lines.on('close', stop);
    if (options.signal) {
      if (options.signal.aborted) stop();
      else options.signal.addEventListener('abort', stop, { once: true });
    }
  });

  // Told to stop: the turn in flight is aborted, the run closed, the verdicts
  // already taken flushed to the log, and the row left where a later host can
  // pick it up. A step that fails is reported and the rest still run, so a
  // failed flush does not leave the row saying `running`.
  let failure: unknown;
  session.abort();
  await turns;
  try {
    await run.close();
  } catch (err) {
    failure = err;
    note(`close failed: ${describe(err)}`);
  }
  try {
    await gate.flush();
  } catch (err) {
    failure ??= err;
    note(`gate decisions not flushed: ${describe(err)}`);
  }
  try {
    if (failure === undefined) await runLog.state.idle();
    else await runLog.state.failed(failure);
  } catch (err) {
    failure ??= err;
    note(`run ${runId} state not recorded: ${describe(err)}`);
  }
  return failure === undefined ? 0 : 1;
}

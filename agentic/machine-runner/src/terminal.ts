// What a terminal session runs on this machine: a shell in a pty, or one stored
// command line on pipes. The machine's owner writes down what there is; a caller
// only names it.

import { fork, spawn } from 'child_process';
import { once } from 'events';
import os from 'os';
import path from 'path';
import type { Readable } from 'stream';

import { ensureSpawnHelperExecutable, nodePtyRoot } from './spawn-helper';

export interface TerminalPolicy {
  /** Programs that open in a terminal, each a whole argument list. The first is the default. */
  shells: Record<string, string[]>;
  /** Whole command lines for `/bin/sh`, run without a terminal and without input. */
  commands?: Record<string, string>;
  /** Where everything starts. Default: the home directory. */
  cwd?: string;
  /** Names of our variables that a program sees, and what is added to them. */
  env?: { allow?: string[]; set?: Record<string, string> };
}

export interface TerminalExit {
  exitCode: number;
  signal?: number;
}

export interface TerminalProcess {
  onData(listener: (data: Buffer) => void): void;
  onExit(listener: (exit: TerminalExit) => void): void;
  /** While held, nothing more is read and the program waits when its buffer is full. */
  hold(on: boolean): void;
  /** Only a shell takes input and has a size. False when too much of the input before is unread. */
  write?(data: string): boolean;
  resize?(cols: number, rows: number): void;
  /** Ends the program and what it started in its process group. */
  end(): Promise<void>;
}

/** What a program cannot reasonably run without. */
const DEFAULT_ENV_ALLOW = ['PATH', 'HOME', 'TERM', 'LANG', 'USER', 'SHELL'];
const END_GRACE_MS = 2_000;
/** After the last process of a session is gone, what it printed is still being read for this long. */
const DRAIN_MS = 200;
const MAX_UNREAD_INPUT = 1024 * 1024;
/** Not a literal in the call, so that a bundler leaves it alone. */
const PTY_PACKAGE: string = 'node-pty';
const PTY_HELPER = path.join(__dirname, `pty-helper${path.extname(__filename)}`);

/** node-pty is an optional dependency; this rejects on a machine that cannot load it. */
export async function loadPty(): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(PTY_PACKAGE);
  ensureSpawnHelperExecutable(nodePtyRoot());
}

function place(policy: TerminalPolicy): { cwd: string; env: Record<string, string> } {
  const env: Record<string, string> = {};
  for (const name of policy.env?.allow ?? DEFAULT_ENV_ALLOW) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return { cwd: policy.cwd ?? os.homedir(), env: { ...env, ...policy.env?.set } };
}

/** A death by signal has no exit code of its own; report it as a shell would. */
const exitOf = (code: number | null, signal: number | undefined): TerminalExit =>
  signal ? { exitCode: 128 + signal, signal } : { exitCode: code ?? -1 };

const signalOf = (name: NodeJS.Signals | null): number | undefined =>
  name ? os.constants.signals[name] : undefined;

/** Signals a process, or with a negative pid its group. False once there is none. */
function sendSignal(pid: number, name: NodeJS.Signals | 0): boolean {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
}

async function endGroup(pid: number): Promise<void> {
  sendSignal(-pid, 'SIGHUP');
  sendSignal(-pid, 'SIGCONT');
  const deadline = Date.now() + END_GRACE_MS;
  while (sendSignal(-pid, 0)) {
    if (Date.now() >= deadline) {
      sendSignal(-pid, 'SIGKILL');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

/**
 * Hands out what arrives, unless held. It asks for each piece itself: a paused stream is set
 * running again by Node when the process exits.
 */
function readFrom(outputs: Readable[]) {
  let listener: ((data: Buffer) => void) | undefined;
  let held = false;
  let ending = false;
  const read = (): void => {
    for (const output of outputs) {
      for (let data; listener && (!held || ending) && (data = output.read()); ) listener(data);
    }
  };
  const onData = (to: (data: Buffer) => void): void => {
    listener = to;
    outputs.forEach(output => output.on('readable', read));
  };
  return {
    onData,
    hold: (on: boolean): void => {
      held = on;
      read();
    },
    /** The exit arrives only after everything printed was read. */
    readToEnd: (): void => {
      ending = true;
      if (!listener) onData(() => {});
      read();
    }
  };
}

export async function startShell(
  policy: TerminalPolicy,
  argv: string[],
  cols: number,
  rows: number
): Promise<TerminalProcess> {
  const helper = fork(PTY_HELPER, [], {
    detached: true,
    execArgv: [],
    stdio: ['pipe', 'pipe', 'inherit', 'ipc']
  });
  const { stdin, stdout } = helper;
  // It may be gone before this arrives.
  stdin.on('error', () => {});
  let exit: TerminalExit | undefined;
  const { pid, error } = await new Promise<{ pid?: number; error?: string }>((resolve, reject) => {
    helper.on('message', (message: { pid?: number; error?: string } | TerminalExit) => {
      if ('exitCode' in message) exit = exitOf(message.exitCode, message.signal);
      else resolve(message);
    });
    helper.on('error', reject);
    helper.on('close', (code, name) => {
      exit ??= exitOf(code, signalOf(name));
      resolve({ error: 'its process ended' });
    });
    helper.send({ argv, options: { name: 'xterm-256color', cols, rows, ...place(policy) } });
  });
  if (!pid) throw new Error(error);

  const { onData, hold, readToEnd } = readFrom([stdout]);
  return {
    onData,
    onExit: listener => void helper.on('close', () => listener(exit)),
    hold,
    write: data => {
      if (stdin.writableLength > MAX_UNREAD_INPUT) return false;
      stdin.write(data);
      return true;
    },
    resize: (c, r) => void helper.send({ cols: c, rows: r }, () => {}),
    end: async () => {
      readToEnd();
      // After the exit, the pid may be somebody else's.
      if (!exit) await endGroup(pid);
    }
  };
}

/** Rejects when the shell itself could not be started. */
export async function startCommand(policy: TerminalPolicy, line: string): Promise<TerminalProcess> {
  const child = spawn('/bin/sh', ['-c', line], {
    ...place(policy),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await once(child, 'spawn');
  const outputs = [child.stdout, child.stderr];
  const { onData, hold, readToEnd } = readFrom(outputs);
  let closed = false;
  child.on('close', () => (closed = true));
  return {
    onData,
    onExit: listener =>
      void child.on('close', (code, name) => listener(exitOf(code, signalOf(name)))),
    hold,
    end: async () => {
      if (closed) return;
      readToEnd();
      await endGroup(child.pid);
      // Something that left the group may hold the pipes open, and the exit with them.
      setTimeout(() => outputs.forEach(output => output.destroy()), DRAIN_MS).unref();
    }
  };
}

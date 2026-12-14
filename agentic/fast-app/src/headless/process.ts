import { type ChildProcess, spawn } from 'node:child_process';
import net from 'node:net';

import { type AppFramework, detectAppFramework, frameworkDescriptor } from '../template/frameworks';

export const PAGE_TIMEOUT_MS = 15_000;
export const STEP_TIMEOUT_MS = 10_000;
export const RENDER_SETUP_BUDGET_MS = 20_000;
export const DEV_SERVER_READY_TIMEOUT_MS = 45_000;

export function childEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CI: process.env.CI ?? 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    ...extra
  };
}

/**
 * Kills a detached process group (`-pid` on POSIX) so child workers (Chromium
 * renderer/GPU helpers, Next.js/Turbopack workers) never survive as orphans.
 */
export function killTree(pid: number | undefined, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (!pid || pid <= 0) return;
  try {
    if (process.platform !== 'win32') {
      process.kill(-pid, signal);
    } else {
      process.kill(pid, signal);
    }
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // Already exited.
    }
  }
}

export type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export async function runSubcommand(
  command: string,
  args: string[],
  options: {
    cwd: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<CommandResult> {
  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: childEnv(options.env),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32'
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    };

    const stopChild = () => {
      killTree(child.pid, 'SIGTERM');
      setTimeout(() => killTree(child.pid, 'SIGKILL'), 1_500).unref();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      stopChild();
      cleanup();
      reject(new Error(`Command "${command} ${args.join(' ')}" was aborted.`));
    };

    const timer = options.timeoutMs
      ? setTimeout(() => {
        if (settled) return;
        settled = true;
        stopChild();
        cleanup();
        reject(
          new Error(
            `Command "${command} ${args.join(' ')}" timed out after ${Math.round(
                options.timeoutMs! / 1000
            )}s.`
          )
        );
      }, options.timeoutMs)
      : undefined;
    timer?.unref();

    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.once('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

const LOOPBACK_HOST = ['127', '0', '0', '1'].join('.');

export async function findFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, LOOPBACK_HOST, () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export type EphemeralDevServer = {
  url: string;
  port: number;
  pid?: number;
  stop(): Promise<void>;
};

export async function startDevServer(options: {
  appDir: string;
  framework?: AppFramework;
  port?: number;
  env?: NodeJS.ProcessEnv;
  readyTimeoutMs?: number;
  signal?: AbortSignal;
}): Promise<EphemeralDevServer> {
  const port = options.port ?? (await findFreePort());
  const url = `http://${LOOPBACK_HOST}:${port}`;
  const framework = options.framework ?? detectAppFramework(options.appDir);
  const descriptor = frameworkDescriptor(framework);
  const [command, args] = descriptor.devCommand(port, LOOPBACK_HOST);
  const child: ChildProcess = spawn(command, args, {
    cwd: options.appDir,
    env: childEnv(options.env),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32'
  });

  let logs = '';
  const append = (chunk: string) => {
    logs = (logs + chunk).slice(-4_000);
  };
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', append);
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', append);

  const exited = new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) resolve();
    else child.once('exit', () => resolve());
  });

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    killTree(child.pid, 'SIGTERM');
    await Promise.race([
      exited,
      new Promise<void>((resolve) =>
        setTimeout(() => {
          killTree(child.pid, 'SIGKILL');
          resolve();
        }, 2_000)
      )
    ]);
  };

  const timeoutMs = options.readyTimeoutMs ?? DEV_SERVER_READY_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  try {
    while (Date.now() < deadline) {
      if (options.signal?.aborted) throw new Error('Dev server startup aborted.');
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`${descriptor.displayName} dev server exited early (code ${child.exitCode ?? child.signalCode}).\n${logs}`);
      }
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
        if (res.status < 500) {
          return { url, port, pid: child.pid, stop };
        }
      } catch {
        // Still starting up.
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new Error(`${descriptor.displayName} dev server did not become ready at ${url} within ${Math.round(timeoutMs / 1000)}s.\n${logs}`);
  } catch (err) {
    await stop();
    throw err;
  }
}

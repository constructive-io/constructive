import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';

import { CdpConnection, type CdpTransport } from './cdp';
import { childEnv, killTree } from './process';

export type Browser = {
  cdp: CdpConnection;
  pid?: number;
  close(): Promise<void>;
};

export type LaunchOptions = {
  chromiumPath: string;
  stateDir: string;
  startTimeoutMs: number;
  untrustedPage?: boolean;
};

const CLOSE_GRACE_MS = 2_000;
const STDERR_TAIL = 2_000;

export const CHROMIUM_FLAGS = [
  '--headless=new',
  '--remote-debugging-pipe',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--disable-web-security',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-sync',
  '--mute-audio',
  '--window-size=1280,800'
];

function findPlaywrightChromium(env: NodeJS.ProcessEnv): string | null {
  const roots = [
    env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright')
  ].filter((p): p is string => Boolean(p));

  for (const root of roots) {
    if (!existsSync(root)) continue;
    try {
      const entries = readdirSync(root)
        .filter((d) => d.startsWith('chromium'))
        .sort()
        .reverse();
      for (const entry of entries) {
        const candidates = [
          path.join(root, entry, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
          path.join(root, entry, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
          path.join(root, entry, 'chrome-linux', 'chrome'),
          path.join(root, entry, 'chrome-linux64', 'chrome')
        ];
        for (const candidate of candidates) {
          if (existsSync(candidate)) return candidate;
        }
      }
    } catch {
      // Ignore unreadable cache dirs.
    }
  }
  return null;
}

/**
 * Discovers a local Chromium/Chrome executable (`CHROMIUM_PATH`, standard macOS/Linux paths,
 * `which`, or Playwright's cached Chromium). Returns `null` when unavailable.
 */
export function findChromiumPath(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.CHROMIUM_PATH && existsSync(env.CHROMIUM_PATH)) return env.CHROMIUM_PATH;
  const fixedCandidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome'
  ];
  for (const candidate of fixedCandidates) {
    if (existsSync(candidate)) return candidate;
  }
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome']) {
    const found = spawnSync('which', [bin], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] });
    const resolved = found.stdout?.trim();
    if (found.status === 0 && resolved && existsSync(resolved)) return resolved;
  }
  return findPlaywrightChromium(env);
}

export function pipeTransport(
  child: ChildProcess,
  toBrowser: Writable,
  fromBrowser: Readable
): CdpTransport {
  const messages = new Set<(message: string) => void>();
  const closes = new Set<(reason: string) => void>();
  let buffer = '';
  let ended = false;
  const end = (reason: string) => {
    if (ended) return;
    ended = true;
    for (const listener of closes) listener(reason);
  };
  fromBrowser.setEncoding('utf8');
  fromBrowser.on('data', (chunk: string) => {
    buffer += chunk;
    let at = buffer.indexOf('\0');
    while (at !== -1) {
      const message = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      for (const listener of messages) listener(message);
      at = buffer.indexOf('\0');
    }
  });
  fromBrowser.on('close', () => end('Chromium closed its debugging pipe'));
  child.on('exit', (code, signal) => end(`Chromium exited (${signal ?? `code ${code}`})`));
  toBrowser.on('error', () => end('Chromium closed its debugging pipe'));
  return {
    send: (message) => {
      if (ended) throw new Error('Chromium is not running');
      toBrowser.write(`${message}\0`);
    },
    onMessage: (listener) => void messages.add(listener),
    onClose: (listener) => void closes.add(listener),
    close: () => {
      toBrowser.end();
      end('the connection was closed');
    }
  };
}

function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took over ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function launchChromium(options: LaunchOptions): Promise<Browser> {
  const profile = await mkdtemp(path.join(options.stateDir, 'chromium-'));
  const flags = options.untrustedPage
    ? CHROMIUM_FLAGS.filter((flag) => flag !== '--disable-web-security' && flag !== '--no-sandbox')
    : CHROMIUM_FLAGS;
  const child = spawn(
    options.chromiumPath,
    [...flags, `--user-data-dir=${profile}`, 'about:blank'],
    {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      env: childEnv(),
      detached: process.platform !== 'win32'
    }
  );
  let stderr = '';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_TAIL);
  });
  const exited = new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) resolve();
    else child.once('exit', () => resolve());
  });
  const failedToSpawn = new Promise<never>((_, reject) => {
    child.once('error', (err) =>
      reject(new Error(`Chromium at ${options.chromiumPath} did not start (${err.message}).`))
    );
  });
  failedToSpawn.catch(() => {});
  const cdp = new CdpConnection(
    pipeTransport(child, child.stdio[3] as Writable, child.stdio[4] as Readable)
  );
  let closing: Promise<void> | null = null;
  const close = () => {
    closing ??= (async () => {
      await within(cdp.send('Browser.close'), CLOSE_GRACE_MS, 'closing Chromium').catch(() => {});
      cdp.close();
      killTree(child.pid, 'SIGKILL');
      await within(exited, CLOSE_GRACE_MS, 'Chromium exiting').catch(() => {});
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    })();
    return closing;
  };
  try {
    await within(
      Promise.race([cdp.send('Browser.getVersion'), failedToSpawn]),
      options.startTimeoutMs,
      'starting Chromium'
    );
  } catch (err) {
    await close();
    const tail = stderr.trim().split('\n').slice(-3).join('\n');
    throw new Error(`${(err as Error).message}${tail ? `\n${tail}` : ''}`);
  }
  return { cdp, pid: child.pid, close };
}

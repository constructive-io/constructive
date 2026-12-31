// Shared CLI probing, semver, filesystem, subprocess lifecycle, record/env
// guard, prompt/handoff formatting, approval normalization, and session
// tracking utilities reused across ACP and Codex
// drivers.

import {
  type ChildProcess,
  execFile as nodeExecFile,
  spawn as nodeSpawn,
} from 'node:child_process';
import { access, constants as fsConstants, stat } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import type { DriverApprovalDecision, DriverApprovalRequest, GuardEvaluation } from '../types.js';

export type GuardPayload = {
  tool_name: string;
  tool_input: unknown;
  tool_use_id?: string;
  cwd?: string;
};

export type GuardContext = {
  workspaceCwd: string;
  extraDenyPaths?: readonly string[];
  chatId?: string;
};

export type GuardEvaluator = (
  payload: GuardPayload,
  ctx: GuardContext,
) => GuardEvaluation | Promise<GuardEvaluation>;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

export const asNonEmptyString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

export const asFiniteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export const asPositiveNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

export const errorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export function defined<T extends Record<string, unknown>>(
  obj: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value;
  }
  return out as { [K in keyof T]?: Exclude<T[K], undefined> };
}

function getEnvValue(env: Record<string, string | undefined>, targetUpperKey: string): string | undefined {
  let matched: string | undefined;
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && key.toUpperCase() === targetUpperKey) matched = value;
  }
  return matched;
}

export const hasEnvKeyMatch = (
  env: Record<string, string | undefined> | undefined,
  keys: ReadonlySet<string>,
): boolean => Boolean(env && Object.keys(env).some((k) => keys.has(k.toUpperCase())));

export async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const SEMVER_CAPTURE_RE = /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/;
const SEMVER_TUPLE_RE = /\b(\d+)\.(\d+)\.(\d+)\b/;

export const parseSemver = (raw: string): string | undefined => SEMVER_CAPTURE_RE.exec(raw)?.[1];

function extractSemverTuple(raw: string): [number, number, number] | null {
  const match = SEMVER_TUPLE_RE.exec(raw);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function compareSemver(a: string, b: string): number {
  const pa = extractSemverTuple(a) ?? [0, 0, 0];
  const pb = extractSemverTuple(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const diff = pa[i] - pb[i];
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function isExecutable(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  try {
    await access(filePath, platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveExecutablePath(
  command: string,
  env?: Record<string, string | undefined>,
  platform: NodeJS.Platform = process.platform,
): Promise<string | undefined> {
  if (!command) return undefined;
  const isWin = platform === 'win32';
  const pathLib = isWin ? path.win32 : path;
  if (command.includes('/') || command.includes('\\') || pathLib.isAbsolute(command)) {
    return (await isExecutable(command, platform)) ? command : undefined;
  }

  const effectiveEnv = env ?? process.env;
  const pathEnv = getEnvValue(effectiveEnv, 'PATH') ?? getEnvValue(process.env, 'PATH') ?? '';
  const dirs = pathEnv.split(isWin ? ';' : ':').filter(Boolean);
  const exts = isWin
    ? (
      getEnvValue(effectiveEnv, 'PATHEXT') ??
        getEnvValue(process.env, 'PATHEXT') ??
        '.EXE;.CMD;.BAT;.COM'
    )
      .split(';')
      .filter(Boolean)
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = pathLib.join(dir, `${command}${ext}`);
      if (await isExecutable(candidate, platform)) return candidate;
    }
  }
  return undefined;
}

export type ExecOutput = { stdout: string; stderr: string };

export type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: { timeout: number; env?: NodeJS.ProcessEnv },
) => Promise<ExecOutput>;

export function defaultExecFile(
  file: string,
  args: readonly string[],
  options: { timeout: number; env?: NodeJS.ProcessEnv; maxBuffer?: number },
): Promise<ExecOutput> {
  return new Promise((resolve, reject) => {
    nodeExecFile(
      file,
      [...args],
      {
        timeout: options.timeout,
        env: options.env,
        maxBuffer: options.maxBuffer ?? 512 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const out = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        const errOut = typeof stderr === 'string' ? stderr : String(stderr ?? '');
        if (error) {
          const enriched = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
          enriched.stdout = out;
          enriched.stderr = errOut;
          reject(enriched);
          return;
        }
        resolve({ stdout: out, stderr: errOut });
      },
    );
  });
}

export async function execWithTimeout(
  file: string,
  args: readonly string[],
  options: {
    timeoutMs: number;
    env?: NodeJS.ProcessEnv;
    maxBuffer?: number;
    execFile?: ExecFileFn;
  },
): Promise<ExecOutput> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(
        `Command timed out after ${options.timeoutMs}ms: ${file} ${args.join(' ')}`,
      );
      (err as NodeJS.ErrnoException).code = 'ETIMEDOUT';
      reject(err);
    }, options.timeoutMs);
    timer.unref?.();
  });

  const run = options.execFile
    ? options.execFile(file, args, { timeout: options.timeoutMs, env: options.env })
    : defaultExecFile(file, args, {
      timeout: options.timeoutMs,
      env: options.env,
      maxBuffer: options.maxBuffer,
    });

  try {
    return await Promise.race([run, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export type SpawnWithGracefulKillOptions<T> = {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  killGraceMs?: number;
  maxStdoutBytes?: number;
  stdinData?: string;
  spawnFn?: typeof nodeSpawn;
  onLine?: (line: string, finish: (result: T | undefined) => void) => void;
  onComplete?: (stdout: string) => T | undefined;
};

export function spawnWithGracefulKill<T>(
  options: SpawnWithGracefulKillOptions<T>,
): Promise<T | undefined> {
  const killGraceMs = options.killGraceMs ?? 500;
  const maxStdoutBytes = options.maxStdoutBytes ?? 4 * 1024 * 1024;
  let child: ChildProcess;
  try {
    child = (options.spawnFn ?? nodeSpawn)(options.command, [...options.args], {
      ...defined({ cwd: options.cwd, env: options.env }),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch {
    return Promise.resolve(undefined);
  }

  return new Promise<T | undefined>((resolve) => {
    let settled = false;
    let spawnFailed = false;
    let stdoutBuf = '';
    let totalStdoutBytes = 0;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const alive = () => child.exitCode == null && child.signalCode == null;
    const clearKill = () => {
      if (killTimer !== undefined) clearTimeout(killTimer);
      killTimer = undefined;
    };
    const terminate = () => {
      if (spawnFailed || !alive()) return;
      try {
        if (!child.kill('SIGTERM') || !alive()) return;
      } catch {
        return;
      }
      killTimer = setTimeout(() => {
        if (alive()) {
          try {
            child.kill('SIGKILL');
          } catch {
            // Best-effort cleanup.
          }
        }
      }, killGraceMs);
      killTimer.unref?.();
    };
    const finish = (result: T | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(overallTimer);
      terminate();
      resolve(result);
    };

    const overallTimer = setTimeout(() => finish(undefined), options.timeoutMs);
    overallTimer.unref?.();

    const stdoutDecoder = new StringDecoder('utf8');
    const flushTrailingLine = () => {
      if (settled || !options.onLine) return;
      const tail = stdoutBuf;
      stdoutBuf = '';
      if (tail.trim()) options.onLine(tail, finish);
    };

    child.once('error', () => ((spawnFailed = true), clearKill(), finish(undefined)));
    child.once('exit', clearKill);
    child.once('close', (code, signal) => {
      clearKill();
      if (settled) return;
      const remaining = stdoutDecoder.end();
      if (remaining) stdoutBuf += remaining;
      if (options.onLine) {
        flushTrailingLine();
        return finish(undefined);
      }
      if (options.onComplete && code === 0 && signal === null) {
        try {
          return finish(options.onComplete(stdoutBuf));
        } catch {
          return finish(undefined);
        }
      }
      finish(undefined);
    });

    // Drain stderr so the child process can never block on a full pipe buffer.
    child.stderr?.on('data', () => {});
    child.stderr?.on('error', () => {});
    child.stdout?.on('error', () => finish(undefined));
    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      totalStdoutBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk, 'utf8');
      if (totalStdoutBytes > maxStdoutBytes) return finish(undefined);
      stdoutBuf += typeof chunk === 'string' ? chunk : stdoutDecoder.write(chunk);
      if (!options.onLine) return;
      let nl: number;
      while ((nl = stdoutBuf.indexOf('\n')) !== -1 && !settled) {
        const line = stdoutBuf.slice(0, nl);
        stdoutBuf = stdoutBuf.slice(nl + 1);
        options.onLine(line, finish);
      }
    });
    if (options.onLine) {
      child.stdout?.once('end', () => {
        if (settled) return;
        const remaining = stdoutDecoder.end();
        if (remaining) stdoutBuf += remaining;
        flushTrailingLine();
      });
    }
    if (options.stdinData !== undefined) {
      if (!child.stdin) return void (options.stdinData.length > 0 && finish(undefined));
      child.stdin.on('error', () => {});
      try {
        if (options.stdinData.length > 0) child.stdin.write(options.stdinData);
        child.stdin.end();
      } catch {
        if (options.stdinData.length > 0) finish(undefined);
      }
    }
  });
}

export function combineSystemPrompt(
  systemPromptAppend: string | undefined,
  handoffSummary: string | undefined,
): string | undefined {
  const sections = [systemPromptAppend?.trim(), handoffSummary?.trim()].filter(Boolean);
  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

export const formatHandoffMessagesBlock = (
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>,
): string =>
  messages.map((m) => `[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.text}`).join('\n\n');

export const isPersistentApprovalScope = (scope: DriverApprovalDecision['scope']): boolean =>
  scope === 'session' || scope === 'chat' || scope === 'project';

export type NormalizeApprovalQuestionsOptions = {
  idPrefix?: string;
  oneBasedIndex?: boolean;
  idFallbackToQuestion?: boolean;
  defaultAllowFreeform?: boolean;
  freeformField?: 'allowFreeform' | 'isOther';
  allowStringOptions?: boolean;
  includeHeader?: boolean;
};

export function normalizeApprovalQuestions(
  rawQuestions: unknown,
  opts: NormalizeApprovalQuestionsOptions = {},
): NonNullable<DriverApprovalRequest['questions']> {
  if (!Array.isArray(rawQuestions)) return [];
  const idPrefix = opts.idPrefix ?? 'q_';
  const freeformField = opts.freeformField ?? 'allowFreeform';
  const parsed: NonNullable<DriverApprovalRequest['questions']> = [];

  for (let i = 0; i < rawQuestions.length; i++) {
    const raw = rawQuestions[i];
    if (!isRecord(raw) && !opts.idFallbackToQuestion) continue;
    const rec = asRecord(raw);
    const indexLabel = `${idPrefix}${opts.oneBasedIndex ? i + 1 : i}`;
    const rawQuestionText =
      asNonEmptyString(rec.question ?? rec.label ?? rec.prompt) ??
      (opts.idFallbackToQuestion ? String(rec.question ?? '') : undefined);
    const id = opts.idFallbackToQuestion
      ? rawQuestionText || indexLabel
      : (asNonEmptyString(rec.id) ?? indexLabel);
    const question = rawQuestionText ?? (opts.idFallbackToQuestion ? '' : id);

    const options: Array<{ label: string; description?: string }> = [];
    if (Array.isArray(rec.options)) {
      for (const opt of rec.options) {
        if (opts.allowStringOptions && typeof opt === 'string') {
          options.push({ label: opt });
        } else if (isRecord(opt)) {
          const label = opts.allowStringOptions
            ? asNonEmptyString(opt.label ?? opt.name ?? opt.value)
            : typeof opt.label === 'string'
              ? opt.label
              : opts.idFallbackToQuestion
                ? String(opt.label ?? '')
                : '';
          if (label !== undefined && (label.length > 0 || !opts.allowStringOptions)) {
            const desc =
              typeof opt.description === 'string'
                ? opts.allowStringOptions
                  ? asNonEmptyString(opt.description)
                  : opt.description
                : undefined;
            options.push({ label, ...defined({ description: desc }) });
          }
        }
      }
    }

    const header =
      opts.includeHeader && typeof rec.header === 'string' && rec.header.trim().length > 0
        ? rec.header.trim()
        : undefined;
    const allowFreeform =
      opts.defaultAllowFreeform !== undefined
        ? opts.defaultAllowFreeform
        : typeof rec[freeformField] === 'boolean'
          ? (rec[freeformField] as boolean)
          : undefined;

    parsed.push({
      id,
      question,
      ...defined({
        header,
        options: options.length > 0 ? options : undefined,
        multiSelect: typeof rec.multiSelect === 'boolean' ? rec.multiSelect : undefined,
        allowFreeform,
      }),
    });
  }

  return parsed;
}

export class SessionTracker<T extends { dispose(): Promise<void> }> {
  private readonly active = new Set<T>();

  track(session: T): T {
    this.active.add(session);
    const originalDispose = session.dispose.bind(session);
    session.dispose = async () => {
      this.active.delete(session);
      await originalDispose();
    };
    return session;
  }

  async disposeAll(): Promise<void> {
    const sessions = [...this.active];
    this.active.clear();
    await Promise.allSettled(sessions.map((s) => s.dispose()));
  }
}

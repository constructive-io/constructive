// Parallel, bounded, strictly read-only discovery & readiness probing for
// native CLI harnesses (`agy`, `codex`).
//
// Invariants:
// - Never mutates or rotates OAuth tokens or credential files.
// - Never spawns interactive browser login flows.
// - Never hardcodes any hosted Constructive domain.

import { execFile as nodeExecFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { HarnessAuthState, HarnessStatus, ModelInfo } from '../contracts.js';
import {
  harnessDisplayName,
  type HarnessId,
  harnessProviderId,
} from '../contracts.js';


export type DiscoverableHarnessId = 'antigravity' | 'codex';

export const DISCOVERABLE_HARNESS_IDS: readonly DiscoverableHarnessId[] = [
  'antigravity',
  'codex',
] as const;

export const DEFAULT_PROBE_TIMEOUT_MS = 2_000;

export type SemverTuple = readonly [number, number, number];

export type HarnessBinarySpec = {
  readonly id: DiscoverableHarnessId;
  readonly binaryName: string;
  readonly minVersion: string;
  readonly complianceNote?: string;
};

export const HARNESS_BINARY_SPECS: Record<DiscoverableHarnessId, HarnessBinarySpec> = {
  antigravity: {
    id: 'antigravity',
    binaryName: 'agy',
    minVersion: '1.5.25',
  },
  codex: {
    id: 'codex',
    binaryName: 'codex',
    minVersion: '0.170.0',
    complianceNote:
      'Authenticate Codex via OPENAI_API_KEY, CODEX_API_KEY, an OpenAI-compatible gateway, or an approved Sign in with ChatGPT partner integration.',
  },
};

function makeHarnessModel(
  harness: DiscoverableHarnessId,
  id: string,
  name: string,
  contextWindow: number,
  supportsImages = true,
): ModelInfo {
  return {
    provider: harnessProviderId(harness),
    id,
    name,
    harness,
    harnessName: harnessDisplayName(harness),
    supportsImages,
    contextWindow,
  };
}

export const DEFAULT_HARNESS_MODELS: Record<DiscoverableHarnessId, readonly ModelInfo[]> = {
  antigravity: [
    makeHarnessModel('antigravity', 'gemini-4-neon', 'Gemini 4 Neon', 1_000_000, true),
    makeHarnessModel('antigravity', 'gemini-4-carbon', 'Gemini 4 Carbon', 1_000_000, true),
    makeHarnessModel('antigravity', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', 1_000_000, true),
  ],
  codex: [
    makeHarnessModel('codex', 'gpt-6-luna', 'GPT-6 Luna', 272_000, true),
    makeHarnessModel('codex', 'gpt-5.6-luna', 'GPT-5.6 Luna', 272_000, true),
    makeHarnessModel('codex', 'gpt-5.4', 'GPT-5.4', 272_000, true),
  ],
};

export type ExecFileOutput = {
  stdout: string;
  stderr: string;
};

export type DiscoveryExecFile = (
  file: string,
  args: readonly string[],
  options: { timeout: number; env?: NodeJS.ProcessEnv },
) => Promise<ExecFileOutput>;

export type BinaryProbeResult = {
  installed: boolean;
  binaryPath?: string;
  version?: string;
  error?: string;
};

export type ProbeHarnessOptions = {
  /** Override PATH string searched when resolving binaries. */
  pathEnv?: string;
  /** Override environment variables read for auth and child processes. */
  env?: NodeJS.ProcessEnv;
  /** Override home directory inspected for read-only CLI profile indicators. */
  homeDir?: string;
  /** Explicit per-harness binary paths overriding PATH lookup. */
  customPaths?: Partial<Record<HarnessId, string>>;
  /** Per-command timeout in milliseconds (defaults to 2,000 ms). */
  timeoutMs?: number;
  /** Injectable process runner for deterministic unit testing. */
  execFile?: DiscoveryExecFile;
  /** Injectable executable/path existence predicate for deterministic testing. */
  fileExists?: (filePath: string) => boolean;
  /** Optional custom binary prober bypassing PATH + `--version` execution. */
  probeBinary?: (
    id: DiscoverableHarnessId,
    spec: HarnessBinarySpec,
    ctx: { binaryPath?: string; timeoutMs: number },
  ) => Promise<BinaryProbeResult>;
};

export type DiscoverHarnessesOptions = ProbeHarnessOptions & {
  /** Subset of harnesses to probe (defaults to `['antigravity', 'claude', 'codex']`). */
  harnesses?: readonly DiscoverableHarnessId[];
};

const SEMVER_RE = /\b(\d+)\.(\d+)\.(\d+)\b/;
const UNAUTHENTICATED_OUTPUT_RE =
  /\b(not logged in|logged out|unauthenticated|not authenticated|not signed in|no credentials|no active login)\b/i;
const UNKNOWN_STATUS_FLAG_RE = /\b(unknown (flag|option|command)|unrecognized|invalid option)\b/i;

export function parseSemver(raw: string): SemverTuple | null {
  const match = SEMVER_RE.exec(raw);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function formatSemver(version: SemverTuple): string {
  return `${version[0]}.${version[1]}.${version[2]}`;
}

export function compareSemver(a: SemverTuple, b: SemverTuple): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function defaultExecFile(
  file: string,
  args: readonly string[],
  options: { timeout: number; env?: NodeJS.ProcessEnv },
): Promise<ExecFileOutput> {
  return new Promise((resolve, reject) => {
    nodeExecFile(
      file,
      [...args],
      {
        timeout: options.timeout,
        env: options.env,
        maxBuffer: 512 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          const enriched = error as NodeJS.ErrnoException & {
            stdout?: string;
            stderr?: string;
          };
          enriched.stdout = typeof stdout === 'string' ? stdout : String(stdout ?? '');
          enriched.stderr = typeof stderr === 'string' ? stderr : String(stderr ?? '');
          reject(enriched);
          return;
        }
        resolve({
          stdout: typeof stdout === 'string' ? stdout : String(stdout ?? ''),
          stderr: typeof stderr === 'string' ? stderr : String(stderr ?? ''),
        });
      },
    );
  });
}

function defaultExecutableExists(filePath: string): boolean {
  try {
    fs.accessSync(filePath, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function defaultPathExists(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function isNonEmpty(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function isTruthyFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function resolveBinaryFromPath(
  binaryName: string,
  pathEnv: string | undefined,
  fileExists: (candidate: string) => boolean,
): string | undefined {
  if (!pathEnv) return undefined;
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    for (const ext of extensions) {
      const candidate = path.join(trimmed, `${binaryName}${ext}`);
      if (fileExists(candidate)) return candidate;
    }
  }
  return undefined;
}

function firstLine(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function cloneDefaultModels(id: DiscoverableHarnessId): ModelInfo[] {
  return DEFAULT_HARNESS_MODELS[id].map((model) => ({ ...model }));
}

function isNotFoundError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT';
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

async function execWithTimeout(
  execFile: DiscoveryExecFile,
  file: string,
  args: readonly string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
): Promise<ExecFileOutput> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Command timed out after ${timeoutMs}ms: ${file} ${args.join(' ')}`);
      (err as NodeJS.ErrnoException).code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([execFile(file, args, { timeout: timeoutMs, env }), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

type AuthProbeResult = {
  authState: HarnessAuthState;
  authSummary?: string;
  error?: string;
};

async function detectAntigravityAuth(
  binaryPath: string,
  env: NodeJS.ProcessEnv,
  homeDir: string,
  timeoutMs: number,
  execFile: DiscoveryExecFile,
  pathExists: (filePath: string) => boolean,
): Promise<AuthProbeResult> {
  if (isNonEmpty(env.GEMINI_API_KEY)) {
    return {
      authState: 'ready',
      authSummary: 'Authenticated via GEMINI_API_KEY',
    };
  }
  if (isTruthyFlag(env.AGY_ADC_AUTH)) {
    return {
      authState: 'ready',
      authSummary: 'Authenticated via Google ADC (AGY_ADC_AUTH)',
    };
  }

  try {
    const { stdout, stderr } = await execWithTimeout(
      execFile,
      binaryPath,
      ['login', '--status'],
      timeoutMs,
      { ...env, CI: '1' },
    );
    const combined = `${stdout}\n${stderr}`.trim();
    if (UNAUTHENTICATED_OUTPUT_RE.test(combined)) {
      return {
        authState: 'unauthenticated',
        authSummary: firstLine(combined) ?? 'Antigravity CLI is not signed in.',
      };
    }
    return {
      authState: 'ready',
      authSummary: firstLine(stdout) ?? 'Authenticated via Antigravity CLI',
    };
  } catch (err) {
    const errWithIo = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${errWithIo.stdout ?? ''}\n${errWithIo.stderr ?? ''}\n${errWithIo.message ?? ''}`;
    if (UNAUTHENTICATED_OUTPUT_RE.test(combined)) {
      return {
        authState: 'unauthenticated',
        authSummary:
          firstLine(errWithIo.stderr || errWithIo.stdout || '') ??
          'Antigravity CLI is not signed in.',
      };
    }
    // If `--status` is unsupported by an older wrapper/shim, fall back to a
    // strictly read-only check for an initialized local Antigravity CLI profile.
    if (UNKNOWN_STATUS_FLAG_RE.test(combined)) {
      const profileDir = path.join(homeDir, '.gemini', 'antigravity-cli');
      if (pathExists(profileDir)) {
        return {
          authState: 'ready',
          authSummary: 'Local Antigravity profile detected (~/.gemini/antigravity-cli)',
        };
      }
    }
    return {
      authState: 'unauthenticated',
      authSummary: 'Sign in with `agy login`, set GEMINI_API_KEY, or enable AGY_ADC_AUTH.',
    };
  }
}

function detectCodexAuth(env: NodeJS.ProcessEnv): AuthProbeResult {
  if (isNonEmpty(env.OPENAI_API_KEY)) {
    return { authState: 'ready', authSummary: 'Authenticated via OPENAI_API_KEY' };
  }
  if (isNonEmpty(env.CODEX_API_KEY)) {
    return { authState: 'ready', authSummary: 'Authenticated via CODEX_API_KEY' };
  }
  if (
    isNonEmpty(env.OPENAI_BASE_URL) &&
    (isNonEmpty(env.OPENAI_AUTH_TOKEN) ||
      isNonEmpty(env.OPENAI_GATEWAY_TOKEN) ||
      isNonEmpty(env.CODEX_GATEWAY_TOKEN))
  ) {
    return {
      authState: 'ready',
      authSummary: 'Authenticated via OpenAI partner gateway',
    };
  }
  if (isNonEmpty(env.CODEX_PARTNER_AUTH_TOKEN) || isNonEmpty(env.OPENAI_PARTNER_TOKEN)) {
    return {
      authState: 'ready',
      authSummary: 'Authenticated via OpenAI partner integration',
    };
  }
  return {
    authState: 'unauthenticated',
    authSummary: 'Set OPENAI_API_KEY, CODEX_API_KEY, or OpenAI partner gateway credentials.',
  };
}

async function runDefaultBinaryProbe(
  spec: HarnessBinarySpec,
  opts: ProbeHarnessOptions,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  execFile: DiscoveryExecFile,
): Promise<BinaryProbeResult> {
  const customPath = opts.customPaths?.[spec.id];
  const fileExists = opts.fileExists ?? defaultExecutableExists;
  const pathEnv = opts.pathEnv ?? env.PATH;

  let candidates: string[];
  if (customPath) {
    // When running against the real OS (no custom execFile), verify the custom path exists.
    if (!opts.execFile && !fileExists(customPath)) {
      return { installed: false };
    }
    candidates = [customPath];
  } else if (opts.pathEnv !== undefined || opts.fileExists !== undefined || !opts.execFile) {
    const resolvedPath = resolveBinaryFromPath(spec.binaryName, pathEnv, fileExists);
    candidates = resolvedPath ? [resolvedPath] : [];
    if (candidates.length === 0) {
      return { installed: false };
    }
  } else {
    // Caller injected `execFile` without PATH/customPaths overrides: invoke by binary name.
    candidates = [spec.binaryName];
  }

  let firstFailure: BinaryProbeResult | undefined;
  for (const resolvedPath of candidates) {
    try {
      const { stdout, stderr } = await execWithTimeout(
        execFile,
        resolvedPath,
        ['--version'],
        timeoutMs,
        { ...env, CI: '1' },
      );
      const combined = `${stdout}\n${stderr}`;
      const parsed = parseSemver(combined);
      if (!parsed) {
        firstFailure ??= {
          installed: true,
          binaryPath: resolvedPath,
          error: `Could not parse ${spec.binaryName} version from output: ${firstLine(combined) ?? '(empty)'}`,
        };
        continue;
      }
      return {
        installed: true,
        binaryPath: resolvedPath,
        version: formatSemver(parsed),
      };
    } catch (err) {
      if (isNotFoundError(err)) {
        continue;
      }
      firstFailure ??= {
        installed: true,
        binaryPath: resolvedPath,
        error: `Failed to probe ${spec.binaryName} version: ${formatError(err)}`,
      };
    }
  }

  return firstFailure ?? { installed: false };
}

/**
 * Probe a single native CLI harness binary for installation, minimum version,
 * and strictly read-only auth readiness.
 */
export async function probeHarnessBinary(
  id: DiscoverableHarnessId,
  opts: ProbeHarnessOptions = {},
): Promise<HarnessStatus> {
  const spec = HARNESS_BINARY_SPECS[id];
  const name = harnessDisplayName(id);
  const env = opts.env ?? process.env;
  const homeDir = opts.homeDir ?? os.homedir();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const execFile = opts.execFile ?? defaultExecFile;
  const pathExists = opts.fileExists ?? defaultPathExists;

  const baseStatus = {
    id,
    name,
    ...(spec.complianceNote ? { complianceNote: spec.complianceNote } : {}),
  };

  let probe: BinaryProbeResult;
  try {
    if (opts.probeBinary) {
      probe = await opts.probeBinary(id, spec, {
        binaryPath: opts.customPaths?.[id],
        timeoutMs,
      });
    } else {
      probe = await runDefaultBinaryProbe(spec, opts, env, timeoutMs, execFile);
    }
  } catch (err) {
    return {
      ...baseStatus,
      installed: false,
      authState: 'error',
      models: [],
      error: formatError(err),
    };
  }

  if (!probe.installed) {
    return {
      ...baseStatus,
      installed: false,
      authState: 'not_installed',
      models: [],
    };
  }

  if (probe.error) {
    return {
      ...baseStatus,
      installed: true,
      ...(probe.binaryPath ? { binaryPath: probe.binaryPath } : {}),
      ...(probe.version ? { version: probe.version } : {}),
      authState: 'error',
      models: [],
      error: probe.error,
    };
  }

  const parsedVersion = probe.version ? parseSemver(probe.version) : null;
  const minVersion = parseSemver(spec.minVersion)!;
  if (!parsedVersion) {
    return {
      ...baseStatus,
      installed: true,
      ...(probe.binaryPath ? { binaryPath: probe.binaryPath } : {}),
      authState: 'error',
      models: [],
      error: `Unparseable version for ${spec.binaryName}: ${probe.version ?? '(missing)'}`,
    };
  }

  const normalizedVersion = formatSemver(parsedVersion);
  if (compareSemver(parsedVersion, minVersion) < 0) {
    return {
      ...baseStatus,
      installed: true,
      ...(probe.binaryPath ? { binaryPath: probe.binaryPath } : {}),
      version: normalizedVersion,
      authState: 'unsupported_version',
      models: [],
      error: `${name} ${normalizedVersion} is below minimum supported version ${spec.minVersion}.`,
    };
  }

  let auth: AuthProbeResult;
  if (id === 'antigravity') {
    auth = await detectAntigravityAuth(
      probe.binaryPath ?? spec.binaryName,
      env,
      homeDir,
      timeoutMs,
      execFile,
      pathExists,
    );
  } else {
    auth = detectCodexAuth(env);
  }

  return {
    ...baseStatus,
    installed: true,
    ...(probe.binaryPath ? { binaryPath: probe.binaryPath } : {}),
    version: normalizedVersion,
    authState: auth.authState,
    ...(auth.authSummary ? { authSummary: auth.authSummary } : {}),
    ...(auth.error ? { error: auth.error } : {}),
    models: auth.authState === 'ready' ? cloneDefaultModels(id) : [],
  };
}

/**
 * Probe all supported native CLI harnesses (`agy`, `codex`) in parallel
 * with bounded timeouts and strictly read-only auth detection.
 */
export async function discoverHarnesses(
  opts: DiscoverHarnessesOptions = {},
): Promise<HarnessStatus[]> {
  const targets = opts.harnesses ?? DISCOVERABLE_HARNESS_IDS;
  return Promise.all(targets.map((id) => probeHarnessBinary(id, opts)));
}

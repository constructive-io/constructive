// Native ACP v1 client driver for Google Antigravity (`agy acp --process-per-session`)
// and generic ACP Registry agents. Native built-in tools stay ON; Constructive's tools
// are injected alongside them via loopback MCP and Constructive instructions via
// standard ACP `systemPrompt` or `_meta.antigravity.systemPrompt.append`.

import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import type {
  ChatImageInput,
  ExternalSessionRef,
  HarnessAuthState,
  HarnessStatus,
  ModelInfo,
  PermissionMode,
  ThinkingLevel,
} from '../../contracts.js';
import {
  harnessDisplayName,
  type HarnessId,
  harnessProviderId,
} from '../../contracts.js';
import { scrubHarnessEnv } from '../guard/hard-deny.js';
import type {
  AgentDriver,
  AgentDriverCapabilities,
  AgentDriverSession,
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverContextUsage,
  DriverProbeOptions,
  DriverSessionOptions,
  DriverTurnCallbacks,
  DriverTurnInput,
  DriverTurnResult,
  DriverUsage,
  GuardEvaluation,
} from '../types.js';
import { AcpRpcClient, AcpRpcError, type JsonRpcId } from './acp-rpc.js';

const execFileAsync = promisify(execFile);

const DEFAULT_CLIENT_INFO = {
  name: 'constructive',
  title: 'Constructive',
  version: '0.1.0',
} as const;

const DEFAULT_INIT_TIMEOUT_MS = 30_000;
const DEFAULT_RPC_TIMEOUT_MS = 30_000;
const DEFAULT_CANCEL_SETTLE_MS = 2_000;
const DEFAULT_SESSION_CLOSE_TIMEOUT_MS = 5_000;
const DEFAULT_CONTEXT_WINDOW = 200_000;
const MODEL_PROBE_CACHE_TTL_MS = 5 * 60 * 1_000;
const ANTIGRAVITY_MODEL_PROBE_TIMEOUT_MS = 3_000;
const ANTIGRAVITY_MODEL_PROBE_KILL_GRACE_MS = 500;
const ANTIGRAVITY_MODEL_PROBE_MAX_BUFFER = 2 * 1024 * 1024;
const ANTIGRAVITY_AUTH_ENV_KEYS = new Set(['GEMINI_API_KEY', 'AGY_ADC_AUTH']);

export type AcpFallbackModel = {
  id: string;
  name: string;
  contextWindow?: number;
  supportsImages?: boolean;
};

const ANTIGRAVITY_FALLBACK_MODELS: readonly AcpFallbackModel[] = [
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', contextWindow: 1_000_000, supportsImages: true },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    contextWindow: 1_000_000,
    supportsImages: true,
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    contextWindow: 1_000_000,
    supportsImages: true,
  },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', contextWindow: 200_000, supportsImages: true },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    contextWindow: 200_000,
    supportsImages: true,
  },
];

export type AcpAuthMethod = {
  id: string;
  name?: string;
  description?: string;
  type?: string;
  args?: string[];
};

export type AcpAgentCapabilities = {
  loadSession?: boolean;
  load_session?: boolean;
  promptCapabilities?: {
    image?: boolean;
    audio?: boolean;
    embeddedContext?: boolean;
  };
  prompt_capabilities?: {
    image?: boolean;
    audio?: boolean;
    embeddedContext?: boolean;
  };
  sessionCapabilities?: {
    resume?: Record<string, unknown> | boolean;
    close?: Record<string, unknown> | boolean;
    load?: Record<string, unknown> | boolean;
    list?: Record<string, unknown> | boolean;
    fork?: Record<string, unknown> | boolean;
    additionalDirectories?: Record<string, unknown> | boolean;
    systemPrompt?:
      | boolean
      | {
          append?: boolean;
          override?: boolean;
          mode?: { append?: boolean; override?: boolean };
        };
  };
  session_capabilities?: AcpAgentCapabilities['sessionCapabilities'];
  mcpCapabilities?: {
    http?: boolean;
    sse?: boolean;
    stdio?: boolean;
  };
  mcp_capabilities?: AcpAgentCapabilities['mcpCapabilities'];
  auth?: {
    logout?: Record<string, unknown> | boolean;
  };
  _meta?: {
    antigravity?: {
      tier?: boolean;
      systemPrompt?: { append?: boolean };
      autoReview?: boolean;
      turnUsage?: boolean;
    };
    [key: string]: unknown;
  };
};

export type AcpInitializeResult = {
  protocolVersion?: number;
  agentInfo?: { name?: string; title?: string; version?: string };
  agentCapabilities?: AcpAgentCapabilities;
  authMethods?: AcpAuthMethod[];
};

export type AcpConfigSelectOption = {
  value: string;
  name?: string;
  description?: string;
};

export type AcpConfigSelectGroup = {
  group: string;
  name?: string;
  options: AcpConfigSelectOption[];
};

export type AcpConfigOption = {
  id: string;
  name?: string;
  description?: string;
  category?: string;
  type?: string;
  currentValue?: string;
  options?: Array<AcpConfigSelectOption | AcpConfigSelectGroup>;
};

export type AcpDriverConfig = {
  /** Canonical harness identifier (e.g. `'antigravity'` or `'acp:gemini'`). */
  id: HarnessId;
  /** User-facing display label. Defaults to `harnessDisplayName(id)`. */
  name?: string;
  /** Executable name or absolute path (e.g. `'agy'`). */
  command: string;
  /** Arguments passed to launch the ACP stdio server. */
  args?: readonly string[];
  /** Working directory for spawning the ACP server process. */
  cwd?: string;
  /** Environment overrides for the spawned ACP process. */
  env?: Record<string, string>;
  /**
   * Process lifecycle mode:
   * - `'shared'` (default): one persistent ACP server per driver, reused across sessions.
   * - `'per-session'`: spawn a dedicated ACP server process for each `createSession()`.
   */
  processMode?: 'shared' | 'per-session';
  /** Client metadata sent during `initialize`. */
  clientInfo?: { name: string; title?: string; version: string };
  /** Timeout for `initialize` RPC in milliseconds (default: 30_000). */
  initTimeoutMs?: number;
  /** Timeout for session setup / config RPCs in milliseconds (default: 30_000). */
  rpcTimeoutMs?: number;
  /** Settle timeout after sending `session/cancel` before force-aborting (default: 2_000). */
  cancelSettleMs?: number;
  /** Graceful shutdown delay between SIGTERM and SIGKILL (default: 2_000). */
  closeGraceMs?: number;
  /** Fallback models exposed by `listModels()` before `configOptions` are observed. */
  fallbackModels?: readonly AcpFallbackModel[];
  /** Enables Antigravity-specific `_meta` fields (`eagerMcpServers`, `systemPrompt.append`, error checks). */
  isAntigravity?: boolean;
  /** Args used by `probe()` to query binary version (default: `['--version']`). */
  versionArgs?: readonly string[];
  /** Optional custom out-of-band model catalog probe override (useful in tests). */
  probeModels?: (ctx: {
    binaryPath: string;
    env: Record<string, string | undefined>;
    authSummary?: string;
  }) => Promise<ModelInfo[] | undefined>;
  /** Optional compliance note surfaced on `HarnessStatus`. */
  complianceNote?: string;
  /** Default host machine identifier stamped on `ExternalSessionRef`. */
  hostMachineId?: string;
  /** Optional guardrail evaluator checked before presenting or approving tool permissions. */
  evaluateGuard?: (payload: {
    toolName: string;
    input?: unknown;
    cwd: string;
    extraDenyPaths?: readonly string[];
  }) => GuardEvaluation;
  /** Optional stdio MCP relay fallback when an ACP agent lacks HTTP MCP support. */
  stdioMcpBridge?: {
    command: string;
    args: readonly string[];
    urlEnvVar?: string;
    tokenEnvVar?: string;
  };
};

export type AntigravityDriverOptions = {
  binaryPath?: string;
  args?: readonly string[];
  cwd?: string;
  env?: Record<string, string>;
  processMode?: 'shared' | 'per-session';
  sandbox?: boolean;
  addDirs?: readonly string[];
  initTimeoutMs?: number;
  rpcTimeoutMs?: number;
  cancelSettleMs?: number;
  closeGraceMs?: number;
  hostMachineId?: string;
  evaluateGuard?: AcpDriverConfig['evaluateGuard'];
  probeModels?: AcpDriverConfig['probeModels'];
};

export type ProbeAntigravityCliModelsOptions = {
  binaryPath: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  killGraceMs?: number;
  harness?: HarnessId;
  harnessName?: string;
  supportsImages?: boolean;
  knownContextWindows?: ReadonlyMap<string, number>;
};

type NormalizedCapabilities = {
  mcpHttp: boolean;
  promptImage: boolean;
  sessionResume: boolean;
  sessionClose: boolean;
  additionalDirectories: boolean;
  sessionSystemPromptAppend: boolean;
  antigravitySystemPromptAppend: boolean;
  antigravityTurnUsage: boolean;
};

type AcpModeInfo = {
  id: string;
  name?: string;
  description?: string;
};

type AcpSessionOpenResponse = {
  sessionId?: string;
  configOptions?: AcpConfigOption[];
  modes?: {
    currentModeId?: string;
    availableModes?: AcpModeInfo[];
  };
  models?: {
    currentModelId?: string;
    availableModels?: Array<{ modelId: string; name?: string; description?: string }>;
  };
  _meta?: Record<string, unknown>;
};

type AcpPromptResponse = {
  stopReason?: string;
  usage?: Record<string, unknown>;
  errorMessage?: string;
  _meta?: Record<string, unknown>;
};

type AcpMcpServerEntry =
  | {
      type: 'http';
      name: string;
      url: string;
      headers: Array<{ name: string; value: string }>;
      eager?: boolean;
    }
  | {
      name: string;
      command: string;
      args: string[];
      env: Array<{ name: string; value: string }>;
    };

type AcpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

type TrackedToolState = {
  id: string;
  name: string;
  ended: boolean;
  lastDiff?: string;
  emittedDiffs: Set<string>;
};

type SettledPromptOutcome = {
  ok: boolean;
  value?: AcpPromptResponse;
  error?: unknown;
};

type ActiveTurnState = {
  turnId: string;
  callbacks: DriverTurnCallbacks;
  finalText: string;
  finalThinking: string;
  aborted: boolean;
  settled: boolean;
  hasActivity: boolean;
  tools: Map<string, TrackedToolState>;
  pendingPrompts: Set<Promise<SettledPromptOutcome>>;
  usage?: DriverUsage;
  usageUpdatedFromPrompt: boolean;
  turnCostBaselineUsd: number;
  abortPromise: Promise<void>;
  triggerAbort: () => void;
  forceCancel?: () => void;
};

type AcpConnection = {
  readonly rpc: AcpRpcClient;
  readonly initResult: AcpInitializeResult;
  readonly caps: NormalizedCapabilities;
  readonly sessions: Map<string, AcpSessionImpl>;
  readonly dispose: () => Promise<void>;
};

const THOUGHT_OPTION_IDS = new Set(['thought_level', 'thinking_level', 'reasoning_effort']);

const THINKING_ORDER: readonly ThinkingLevel[] = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

const THINKING_ALIASES: Record<ThinkingLevel, readonly string[]> = {
  off: ['off', 'none', 'disabled', '0'],
  minimal: ['minimal', 'min'],
  low: ['low'],
  medium: ['medium', 'med', 'normal'],
  high: ['high'],
  xhigh: ['xhigh', 'extra', 'extra_high', 'extra-high', 'very_high', 'very-high'],
  max: ['max', 'maximum'],
};

const ANTIGRAVITY_EXECUTOR_ERROR_PATTERNS: readonly RegExp[] = [
  /⚠\s*agent executor error:/i,
  /\bagent connection was lost\b/i,
  /\bagent execution error:/i,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function normalizeCapabilities(
  initResult: AcpInitializeResult,
  isAntigravity: boolean,
): NormalizedCapabilities {
  const raw = initResult.agentCapabilities;
  const sessionCaps = raw?.sessionCapabilities ?? raw?.session_capabilities;
  const mcpCaps = raw?.mcpCapabilities ?? raw?.mcp_capabilities;
  const promptCaps = raw?.promptCapabilities ?? raw?.prompt_capabilities;
  const agyMeta = raw?._meta?.antigravity;

  const sysPromptCap = sessionCaps?.systemPrompt;
  const sessionSystemPromptAppend =
    sysPromptCap === true ||
    (isRecord(sysPromptCap) &&
      (sysPromptCap.append === true ||
        (isRecord(sysPromptCap.mode) && sysPromptCap.mode.append === true) ||
        (sysPromptCap.append === undefined && sysPromptCap.mode === undefined)));

  return {
    mcpHttp: Boolean(mcpCaps?.http),
    promptImage: promptCaps?.image !== undefined ? Boolean(promptCaps.image) : isAntigravity,
    sessionResume: Boolean(sessionCaps?.resume),
    sessionClose: Boolean(sessionCaps?.close),
    additionalDirectories: Boolean(sessionCaps?.additionalDirectories),
    sessionSystemPromptAppend,
    antigravitySystemPromptAppend: Boolean(agyMeta?.systemPrompt?.append),
    antigravityTurnUsage: Boolean(agyMeta?.turnUsage),
  };
}

function flattenConfigOptions(options: AcpConfigOption['options']): AcpConfigSelectOption[] {
  if (!Array.isArray(options)) return [];
  const flat: AcpConfigSelectOption[] = [];
  for (const item of options) {
    if (!isRecord(item)) continue;
    const rec: Record<string, unknown> = item;
    if (Array.isArray(rec.options)) {
      for (const nested of rec.options) {
        if (isRecord(nested) && typeof nested.value === 'string') {
          flat.push({
            value: nested.value,
            name: asNonEmptyString(nested.name),
            description: asNonEmptyString(nested.description),
          });
        }
      }
    } else if (typeof rec.value === 'string') {
      flat.push({
        value: rec.value,
        name: asNonEmptyString(rec.name),
        description: asNonEmptyString(rec.description),
      });
    }
  }
  return flat;
}

function inferContextWindow(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (lower.includes('gemini')) return 1_000_000;
  return DEFAULT_CONTEXT_WINDOW;
}

const ANSI_ESC = String.fromCharCode(0x1b);
const ANSI_BEL = String.fromCharCode(0x07);
const ANSI_ESCAPE_RE = new RegExp(
  `${ANSI_ESC}\\][^${ANSI_BEL}${ANSI_ESC}]*(?:${ANSI_BEL}|${ANSI_ESC}\\\\)|${ANSI_ESC}\\[[0-?]*[ -/]*[@-~]|${ANSI_ESC}[@-Z\\\\-_]`,
  'g',
);

const AGY_MODEL_ID_RE = /^[a-z0-9][a-z0-9._:/-]*[a-z0-9]$/i;
const AGY_HEADER_ID_SET = new Set(['id', 'model', 'model_id', 'model-id']);
const AGY_HEADER_NAME_RE = /^(?:name|display\s*name|label|description)$/i;
const AGY_EFFORT_ID_SUFFIX_RE = /^(.+)-(off|none|minimal|low|medium|high|xhigh|extra|max)$/i;
const AGY_EFFORT_NAME_SUFFIX_RE =
  /\s*\((off|none|minimal|low|medium|high|xhigh|extra(?:\s+high)?|max(?:imum)?)\)\s*$/i;

function stripAnsiCodes(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '');
}

/**
 * Parses `agy models` stdout into canonical `ModelInfo[]` matching the base
 * model family IDs exposed by `agy acp` `configOptions[category === 'model']`.
 * Strips ANSI escape sequences and `\r` spinner frames, skips non-table status
 * lines/headers, collapses effort-suffixed rows (`-low`/`-medium`/`-high`/`-xhigh`/...)
 * into base family IDs while preserving non-effort variants such as
 * `gemini-pro-orchestrator-neon`, and deduplicates in first-seen order.
 */
export function parseAntigravityModelsOutput(
  stdout: string,
  meta?: {
    harness?: HarnessId;
    harnessName?: string;
    supportsImages?: boolean;
    knownContextWindows?: ReadonlyMap<string, number>;
  },
): ModelInfo[] {
  if (!stdout) return [];

  const harness: HarnessId = meta?.harness ?? 'antigravity';
  const harnessName = meta?.harnessName ?? harnessDisplayName(harness);
  const supportsImages = meta?.supportsImages ?? true;
  const provider = harnessProviderId(harness);

  type RawRow = {
    rawId: string;
    rawName: string;
    baseCandidate?: string;
    effortSuffix?: string;
    hasEffortNameSuffix: boolean;
  };

  const rows: RawRow[] = [];
  const allRawIds = new Set<string>();
  const effortSuffixesByBase = new Map<string, Set<string>>();

  const normalized = stdout.replace(/\r+\n/g, '\n').replace(/\r+$/, '');
  for (const rawLine of normalized.split('\n')) {
    const clean = stripAnsiCodes(rawLine);
    const segment = clean.includes('\r') ? (clean.split('\r').pop() ?? '') : clean;
    const trimmed = segment.trim();
    if (!trimmed) continue;

    const cols = trimmed.split(/\t+|\s{2,}/);
    if (cols.length < 2) continue;

    const rawId = cols[0].trim();
    const rawName = cols.slice(1).join(' ').trim();
    if (!rawId || !rawName || !AGY_MODEL_ID_RE.test(rawId)) continue;
    if (AGY_HEADER_ID_SET.has(rawId.toLowerCase()) && AGY_HEADER_NAME_RE.test(rawName)) {
      continue;
    }

    const idMatch = rawId.match(AGY_EFFORT_ID_SUFFIX_RE);
    const baseCandidate = idMatch?.[1];
    const effortSuffix = idMatch?.[2]?.toLowerCase();
    const hasEffortNameSuffix = AGY_EFFORT_NAME_SUFFIX_RE.test(rawName);

    allRawIds.add(rawId);
    if (baseCandidate && effortSuffix) {
      let suffixes = effortSuffixesByBase.get(baseCandidate);
      if (!suffixes) {
        suffixes = new Set<string>();
        effortSuffixesByBase.set(baseCandidate, suffixes);
      }
      suffixes.add(effortSuffix);
    }

    rows.push({
      rawId,
      rawName,
      baseCandidate,
      effortSuffix,
      hasEffortNameSuffix,
    });
  }

  const out: ModelInfo[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const shouldCollapse =
      row.baseCandidate !== undefined &&
      (row.hasEffortNameSuffix ||
        (effortSuffixesByBase.get(row.baseCandidate)?.size ?? 0) >= 2 ||
        allRawIds.has(row.baseCandidate));

    const id = shouldCollapse && row.baseCandidate ? row.baseCandidate : row.rawId;
    if (seen.has(id)) continue;
    seen.add(id);

    const strippedName =
      shouldCollapse && row.hasEffortNameSuffix
        ? row.rawName.replace(AGY_EFFORT_NAME_SUFFIX_RE, '').trim()
        : row.rawName;
    const name = strippedName || id;

    out.push({
      provider,
      id,
      name,
      harness,
      harnessName,
      supportsImages,
      contextWindow: meta?.knownContextWindows?.get(id) ?? inferContextWindow(id),
    });
  }

  return out;
}

/**
 * Out-of-band read-only model discovery via `agy models`.
 * Bounds total execution to `timeoutMs` (default 3s) with SIGTERM -> SIGKILL
 * escalation and unref'd timers, and returns `undefined` on any error/timeout.
 */
export async function probeAntigravityCliModels(
  options: ProbeAntigravityCliModelsOptions,
): Promise<ModelInfo[] | undefined> {
  if (!options.binaryPath) return undefined;

  const timeoutMs = options.timeoutMs ?? ANTIGRAVITY_MODEL_PROBE_TIMEOUT_MS;
  const killGraceMs = options.killGraceMs ?? ANTIGRAVITY_MODEL_PROBE_KILL_GRACE_MS;
  const childEnv = scrubHarnessEnv(process.env, options.env);

  return new Promise<ModelInfo[] | undefined>((resolve) => {
    let settled = false;
    let killEscalationTimer: ReturnType<typeof setTimeout> | undefined;
    let overallTimer: ReturnType<typeof setTimeout> | undefined;

    const clearTimers = (): void => {
      if (overallTimer !== undefined) {
        clearTimeout(overallTimer);
        overallTimer = undefined;
      }
      if (killEscalationTimer !== undefined) {
        clearTimeout(killEscalationTimer);
        killEscalationTimer = undefined;
      }
    };

    const finish = (result: ModelInfo[] | undefined): void => {
      if (settled) return;
      settled = true;
      clearTimers();
      resolve(result);
    };

    let child: ReturnType<typeof execFile>;
    try {
      child = execFile(
        options.binaryPath,
        ['models'],
        {
          maxBuffer: ANTIGRAVITY_MODEL_PROBE_MAX_BUFFER,
          env: childEnv,
          windowsHide: true,
        },
        (err, stdout) => {
          if (settled) return;
          if (err || typeof stdout !== 'string') {
            finish(undefined);
            return;
          }
          const parsed = parseAntigravityModelsOutput(stdout, {
            harness: options.harness,
            harnessName: options.harnessName,
            supportsImages: options.supportsImages,
            knownContextWindows: options.knownContextWindows,
          });
          finish(parsed.length > 0 ? parsed : undefined);
        },
      );
    } catch {
      finish(undefined);
      return;
    }

    const clearKillEscalation = (): void => {
      if (killEscalationTimer !== undefined) {
        clearTimeout(killEscalationTimer);
        killEscalationTimer = undefined;
      }
    };

    const isChildAlive = (): boolean =>
      (child.exitCode === null || child.exitCode === undefined) &&
      (child.signalCode === null || child.signalCode === undefined);

    child.stdin?.on('error', () => {
      // Ignore EPIPE if the child exits immediately.
    });
    try {
      child.stdin?.end();
    } catch {
      // Best-effort EOF so a child waiting on stdin never stalls until timeout.
    }

    child.once('exit', clearKillEscalation);
    child.once('close', clearKillEscalation);
    child.once('error', clearKillEscalation);

    overallTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (overallTimer !== undefined) {
        clearTimeout(overallTimer);
        overallTimer = undefined;
      }
      if (isChildAlive()) {
        try {
          child.kill('SIGTERM');
        } catch {
          // Process may already have exited.
        }
        if (isChildAlive()) {
          killEscalationTimer = setTimeout(() => {
            if (isChildAlive()) {
              try {
                child.kill('SIGKILL');
              } catch {
                // Best-effort cleanup.
              }
            }
          }, killGraceMs);
          killEscalationTimer.unref?.();
        }
      }
      resolve(undefined);
    }, timeoutMs);
    overallTimer.unref?.();
  });
}

export function parseAcpModelsFromConfigOptions(
  configOptions: readonly AcpConfigOption[] | undefined,
  meta: {
    harness: HarnessId;
    harnessName: string;
    supportsImages: boolean;
    knownContextWindows?: ReadonlyMap<string, number>;
  },
): ModelInfo[] {
  if (!Array.isArray(configOptions)) return [];
  const modelOption =
    configOptions.find((opt) => opt.category === 'model') ??
    configOptions.find((opt) => opt.id === 'model');
  if (!modelOption) return [];

  const choices = flattenConfigOptions(modelOption.options);
  const provider = harnessProviderId(meta.harness);
  return choices.map((choice) => ({
    provider,
    id: choice.value,
    name: choice.name ?? choice.value,
    harness: meta.harness,
    harnessName: meta.harnessName,
    supportsImages: meta.supportsImages,
    contextWindow: meta.knownContextWindows?.get(choice.value) ?? inferContextWindow(choice.value),
  }));
}

function parseLegacyAvailableModels(
  models: AcpSessionOpenResponse['models'],
  meta: {
    harness: HarnessId;
    harnessName: string;
    supportsImages: boolean;
    knownContextWindows?: ReadonlyMap<string, number>;
  },
): ModelInfo[] {
  const available = models?.availableModels;
  if (!Array.isArray(available) || available.length === 0) return [];
  const provider = harnessProviderId(meta.harness);
  return available
    .filter((m) => typeof m.modelId === 'string' && m.modelId.length > 0)
    .map((m) => ({
      provider,
      id: m.modelId,
      name: m.name ?? m.modelId,
      harness: meta.harness,
      harnessName: meta.harnessName,
      supportsImages: meta.supportsImages,
      contextWindow: meta.knownContextWindows?.get(m.modelId) ?? inferContextWindow(m.modelId),
    }));
}

export function mapThinkingLevelToOption(
  level: ThinkingLevel,
  choices: readonly AcpConfigSelectOption[],
): string | undefined {
  if (choices.length === 0) return undefined;

  const findForLevel = (target: ThinkingLevel): string | undefined => {
    const aliases = THINKING_ALIASES[target];
    for (const choice of choices) {
      const val = choice.value.toLowerCase();
      const label = (choice.name ?? '').toLowerCase();
      if (aliases.includes(val) || aliases.includes(label)) {
        return choice.value;
      }
    }
    return undefined;
  };

  const direct = findForLevel(level);
  if (direct !== undefined) return direct;

  const idx = THINKING_ORDER.indexOf(level);
  if (level === 'off') {
    return undefined;
  }

  // `minimal` steps upward (minimal -> low -> medium); higher levels step downward.
  if (level === 'minimal') {
    for (let i = idx + 1; i < THINKING_ORDER.length; i++) {
      const hit = findForLevel(THINKING_ORDER[i]);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }

  for (let i = idx - 1; i >= 1; i--) {
    const hit = findForLevel(THINKING_ORDER[i]);
    if (hit !== undefined) return hit;
  }
  for (let i = idx + 1; i < THINKING_ORDER.length; i++) {
    const hit = findForLevel(THINKING_ORDER[i]);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function mapPermissionModeToAcpMode(
  mode: PermissionMode,
  availableIds: readonly string[],
): string | undefined {
  const candidates: Record<PermissionMode, readonly string[]> = {
    ask: ['default', 'ask', 'manual'],
    workspace: ['accept-edits', 'acceptEdits', 'workspace'],
    full: ['auto', 'bypassPermissions', 'bypass', 'full'],
  };

  const preferred = candidates[mode] ?? candidates.ask;
  if (availableIds.length > 0) {
    const byLower = new Map<string, string>();
    for (const id of availableIds) {
      byLower.set(id.toLowerCase(), id);
    }
    for (const cand of preferred) {
      const matched = byLower.get(cand.toLowerCase());
      if (matched) return matched;
    }
    return undefined;
  }
  return preferred[0];
}

export function detectAntigravityExecutorError(text: string): string | undefined {
  if (!text) return undefined;
  for (const pattern of ANTIGRAVITY_EXECUTOR_ERROR_PATTERNS) {
    if (pattern.test(text)) {
      const lines = text.split('\n').map((l) => l.trim());
      const matchingLine = lines.find((line) => pattern.test(line));
      return matchingLine || text.trim();
    }
  }
  return undefined;
}

function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(extractTextContent).join('');
  }
  if (!isRecord(content)) return '';
  if (content.type === 'text' && typeof content.text === 'string') {
    return content.text;
  }
  if (content.type === 'content' && content.content !== undefined) {
    return extractTextContent(content.content);
  }
  if (typeof content.text === 'string') {
    return content.text;
  }
  return '';
}

function extractToolName(update: Record<string, unknown>): string {
  if (isRecord(update._meta)) {
    const metaName = asNonEmptyString(update._meta.toolName) ?? asNonEmptyString(update._meta.name);
    if (metaName) return metaName;
  }
  return (
    asNonEmptyString(update.name) ??
    asNonEmptyString(update.title) ??
    asNonEmptyString(update.kind) ??
    'tool'
  );
}

export function formatUnifiedDiff(
  filePath: string | undefined,
  oldText: string | null | undefined,
  newText: string | undefined,
): string {
  const displayPath = filePath || 'file';
  const oldLines = oldText ? oldText.replace(/\r\n/g, '\n').split('\n') : [];
  const newLines = newText ? newText.replace(/\r\n/g, '\n').split('\n') : [];
  // Drop trailing empty element from trailing newline for cleaner hunk counts.
  if (oldLines.length > 0 && oldLines[oldLines.length - 1] === '') oldLines.pop();
  if (newLines.length > 0 && newLines[newLines.length - 1] === '') newLines.pop();

  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);

  const contextBefore = oldLines.slice(Math.max(0, prefix - 3), prefix);
  const contextAfter = oldLines.slice(
    oldLines.length - suffix,
    Math.min(oldLines.length, oldLines.length - suffix + 3),
  );

  const oldStart = Math.max(1, prefix - contextBefore.length + 1);
  const newStart = Math.max(1, prefix - contextBefore.length + 1);
  const oldCount = contextBefore.length + removed.length + contextAfter.length;
  const newCount = contextBefore.length + added.length + contextAfter.length;

  const lines: string[] = [
    `--- a/${displayPath}`,
    `+++ b/${displayPath}`,
    `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
  ];
  for (const line of contextBefore) lines.push(` ${line}`);
  for (const line of removed) lines.push(`-${line}`);
  for (const line of added) lines.push(`+${line}`);
  for (const line of contextAfter) lines.push(` ${line}`);

  return lines.join('\n');
}

function extractDiffsFromContent(content: unknown): Array<{ path?: string; unifiedDiff: string }> {
  if (!Array.isArray(content)) return [];
  const diffs: Array<{ path?: string; unifiedDiff: string }> = [];
  for (const item of content) {
    if (!isRecord(item) || item.type !== 'diff') continue;
    const filePath = asNonEmptyString(item.path);
    const existingDiff = asNonEmptyString(item.unifiedDiff ?? item.diff);
    if (existingDiff) {
      diffs.push({ path: filePath, unifiedDiff: existingDiff });
      continue;
    }
    const oldText = typeof item.oldText === 'string' ? item.oldText : undefined;
    const newText = typeof item.newText === 'string' ? item.newText : undefined;
    if (oldText !== undefined || newText !== undefined) {
      diffs.push({
        path: filePath,
        unifiedDiff: formatUnifiedDiff(filePath, oldText, newText),
      });
    }
  }
  return diffs;
}

function extractToolContentOutput(content: unknown): unknown {
  if (!Array.isArray(content) || content.length === 0) return undefined;
  const texts: string[] = [];
  for (const item of content) {
    if (!isRecord(item)) continue;
    if (item.type === 'diff') continue;
    const text = extractTextContent(item);
    if (text) texts.push(text);
  }
  if (texts.length > 0) return texts.join('\n');
  return undefined;
}

function extractUsageObject(raw: unknown): DriverUsage | undefined {
  if (!isRecord(raw)) return undefined;
  const inputTokens = asNumber(raw.inputTokens ?? raw.input_tokens);
  const outputTokens = asNumber(raw.outputTokens ?? raw.output_tokens);
  const cacheReadTokens = asNumber(
    raw.cachedReadTokens ?? raw.cacheReadTokens ?? raw.cache_read_tokens,
  );
  const cacheWriteTokens = asNumber(
    raw.cachedWriteTokens ?? raw.cacheWriteTokens ?? raw.cache_write_tokens,
  );
  const thinkingTokens = asNumber(raw.thoughtTokens ?? raw.thinkingTokens ?? raw.thinking_tokens);
  const totalTokens = asNumber(raw.totalTokens ?? raw.total_tokens);
  const costUsd = asNumber(raw.costUsd ?? raw.cost_usd);

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    totalTokens === undefined &&
    costUsd === undefined
  ) {
    return undefined;
  }

  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
    ...(thinkingTokens !== undefined ? { thinkingTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
  };
}

function extractPromptUsage(response: AcpPromptResponse): DriverUsage | undefined {
  const direct = extractUsageObject(response.usage);
  if (direct) return direct;
  if (isRecord(response._meta) && isRecord(response._meta.antigravity)) {
    return extractUsageObject(response._meta.antigravity.turnUsage);
  }
  return undefined;
}

function mergeUsage(base: DriverUsage | undefined, incoming: DriverUsage): DriverUsage {
  if (!base) return { ...incoming };
  return {
    inputTokens: incoming.inputTokens || base.inputTokens,
    outputTokens: incoming.outputTokens || base.outputTokens,
    ...(incoming.cacheReadTokens !== undefined || base.cacheReadTokens !== undefined
      ? { cacheReadTokens: incoming.cacheReadTokens ?? base.cacheReadTokens }
      : {}),
    ...(incoming.cacheWriteTokens !== undefined || base.cacheWriteTokens !== undefined
      ? { cacheWriteTokens: incoming.cacheWriteTokens ?? base.cacheWriteTokens }
      : {}),
    ...(incoming.thinkingTokens !== undefined || base.thinkingTokens !== undefined
      ? { thinkingTokens: incoming.thinkingTokens ?? base.thinkingTokens }
      : {}),
    ...(incoming.totalTokens !== undefined || base.totalTokens !== undefined
      ? { totalTokens: incoming.totalTokens ?? base.totalTokens }
      : {}),
    ...(incoming.costUsd !== undefined || base.costUsd !== undefined
      ? { costUsd: incoming.costUsd ?? base.costUsd }
      : {}),
  };
}

function mapPermissionKind(acpKind: string | undefined): DriverApprovalRequest['kind'] {
  if (acpKind === 'execute') return 'command';
  if (acpKind === 'edit' || acpKind === 'delete' || acpKind === 'move') return 'file_change';
  return 'tool';
}

function parseElicitationQuestions(
  params: Record<string, unknown>,
): DriverApprovalRequest['questions'] {
  if (Array.isArray(params.questions)) {
    const parsed: NonNullable<DriverApprovalRequest['questions']> = [];
    for (let i = 0; i < params.questions.length; i++) {
      const q = params.questions[i];
      if (!isRecord(q)) continue;
      const id = asNonEmptyString(q.id) ?? `q${i + 1}`;
      const question = asNonEmptyString(q.question ?? q.label ?? q.prompt) ?? id;
      const rawOptions = Array.isArray(q.options) ? q.options : undefined;
      const options: Array<{ label: string; description?: string }> = [];
      if (rawOptions) {
        for (const opt of rawOptions) {
          if (typeof opt === 'string') {
            options.push({ label: opt });
          } else if (isRecord(opt)) {
            const label = asNonEmptyString(opt.label ?? opt.name ?? opt.value);
            if (label) {
              options.push({ label, description: asNonEmptyString(opt.description) });
            }
          }
        }
      }

      parsed.push({
        id,
        question,
        ...(options.length > 0 ? { options } : {}),
        ...(typeof q.multiSelect === 'boolean' ? { multiSelect: q.multiSelect } : {}),
        ...(typeof q.allowFreeform === 'boolean' ? { allowFreeform: q.allowFreeform } : {}),
      });
    }
    if (parsed.length > 0) return parsed;
  }

  const schema = isRecord(params.requestedSchema) ? params.requestedSchema : undefined;
  const props = schema && isRecord(schema.properties) ? schema.properties : undefined;
  if (!props) {
    const message = asNonEmptyString(params.message ?? params.prompt);
    if (!message) return undefined;
    return [{ id: 'answer', question: message, allowFreeform: true }];
  }

  const questions: NonNullable<DriverApprovalRequest['questions']> = [];
  for (const [key, rawField] of Object.entries(props)) {
    if (!isRecord(rawField)) continue;
    const questionText =
      asNonEmptyString(rawField.title) ?? asNonEmptyString(rawField.description) ?? key;
    let multiSelect = false;
    let options: Array<{ label: string; description?: string }> | undefined;

    if (Array.isArray(rawField.oneOf)) {
      options = [];
      for (const entry of rawField.oneOf) {
        if (!isRecord(entry)) continue;
        const label = asNonEmptyString(entry.title ?? entry.const);
        if (label) {
          options.push({ label, description: asNonEmptyString(entry.description) });
        }
      }
    } else if (Array.isArray(rawField.enum)) {
      const enumNames = Array.isArray(rawField.enumNames) ? rawField.enumNames : [];
      options = rawField.enum.map((val, idx) => ({
        label: asNonEmptyString(enumNames[idx]) ?? String(val),
      }));
    } else if (rawField.type === 'array' && isRecord(rawField.items)) {
      multiSelect = true;
      const items = rawField.items;
      if (Array.isArray(items.oneOf)) {
        options = [];
        for (const entry of items.oneOf) {
          if (!isRecord(entry)) continue;
          const label = asNonEmptyString(entry.title ?? entry.const);
          if (label) {
            options.push({ label, description: asNonEmptyString(entry.description) });
          }
        }
      } else if (Array.isArray(items.enum)) {
        options = items.enum.map((val) => ({ label: String(val) }));
      }
    }

    questions.push({
      id: key,
      question: questionText,
      ...(options && options.length > 0 ? { options } : {}),
      ...(multiSelect ? { multiSelect: true } : {}),
      allowFreeform: !options || options.length === 0,
    });
  }

  return questions.length > 0 ? questions : undefined;
}

function buildElicitationAcceptContent(
  params: Record<string, unknown>,
  decision: DriverApprovalDecision,
): Record<string, unknown> {
  if (decision.updatedInput) return decision.updatedInput;
  const answers = decision.answers ?? {};
  const schema = isRecord(params.requestedSchema) ? params.requestedSchema : undefined;
  const props = schema && isRecord(schema.properties) ? schema.properties : undefined;
  if (!props) return { ...answers };

  const content: Record<string, unknown> = {};
  for (const [key, answer] of Object.entries(answers)) {
    const field = props[key];
    if (!isRecord(field)) {
      content[key] = answer;
      continue;
    }
    // Map display title back to const/enum value when oneOf/enumNames was presented.
    if (typeof answer === 'string') {
      if (Array.isArray(field.oneOf)) {
        const hit = field.oneOf.find(
          (e) => isRecord(e) && (e.title === answer || String(e.const) === answer),
        );
        if (isRecord(hit) && hit.const !== undefined) {
          content[key] = hit.const;
          continue;
        }
      }
      if (Array.isArray(field.enum) && Array.isArray(field.enumNames)) {
        const idx = field.enumNames.indexOf(answer);
        if (idx >= 0 && idx < field.enum.length) {
          content[key] = field.enum[idx];
          continue;
        }
      }
      if (field.type === 'boolean') {
        content[key] = answer.toLowerCase() === 'true' || answer.toLowerCase() === 'yes';
        continue;
      }
      if (field.type === 'number' || field.type === 'integer') {
        const num = Number(answer);
        if (!Number.isNaN(num)) {
          content[key] = num;
          continue;
        }
      }
    }
    content[key] = answer;
  }
  return content;
}

async function resolveExecutablePath(
  command: string,
  env?: Record<string, string>,
): Promise<string | undefined> {
  if (!command) return undefined;

  const isPathLike = command.includes('/') || command.includes('\\');
  if (isPathLike) {
    try {
      await access(command, fsConstants.X_OK);
      return command;
    } catch {
      return undefined;
    }
  }

  const pathEnv = env?.PATH ?? process.env.PATH ?? '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32'
      ? (env?.PATHEXT ?? process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${command}${ext}`);
      try {
        await access(candidate, fsConstants.X_OK);
        return candidate;
      } catch {
        // Continue searching PATH.
      }
    }
  }
  return undefined;
}

function buildCombinedSystemPrompt(
  systemPromptAppend: string | undefined,
  handoff: DriverSessionOptions['handoff'],
  includeHandoff: boolean,
): string | undefined {
  const sections: string[] = [];
  const base = systemPromptAppend?.trim();
  if (base) sections.push(base);

  if (includeHandoff && handoff?.summaryText?.trim()) {
    sections.push(handoff.summaryText.trim());
  }
  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

function isElicitationMethod(method: string): boolean {
  return (
    method === 'elicitation/create' ||
    method === 'session/elicit' ||
    method === 'session/request_elicitation' ||
    method === 'session/ask_question'
  );
}

class AcpSessionImpl implements AgentDriverSession {
  readonly id: string;
  readonly harness: HarnessId;
  readonly capabilities: AgentDriverCapabilities;

  private readonly connection: AcpConnection;
  private readonly cwd: string;
  private readonly rpcTimeoutMs: number;
  private readonly cancelSettleMs: number;
  private readonly isAntigravity: boolean;
  private readonly hostMachineId?: string;
  private readonly hardDenyPaths?: readonly string[];
  private readonly evaluateGuard?: AcpDriverConfig['evaluateGuard'];
  private readonly onConfigOptionsObserved: (options: AcpConfigOption[]) => void;
  private readonly onContextWindowLearned: (modelId: string | undefined, window: number) => void;
  private readonly onDisposeCleanup: () => Promise<void>;

  private configOptions: AcpConfigOption[];
  private availableModes: AcpModeInfo[];
  private permissionMode: PermissionMode;
  private currentModeId?: string;
  private currentModelId?: string;
  private pendingSystemPrefix?: string;
  private contextUsage?: DriverContextUsage;
  private cumulativeCostUsd = 0;
  private externalSessionRef: ExternalSessionRef;
  private activeTurn: ActiveTurnState | null = null;
  private disposed = false;

  constructor(params: {
    sessionId: string;
    harness: HarnessId;
    capabilities: AgentDriverCapabilities;
    connection: AcpConnection;
    cwd: string;
    rpcTimeoutMs: number;
    cancelSettleMs: number;
    isAntigravity: boolean;
    hostMachineId?: string;
    hardDenyPaths?: readonly string[];
    evaluateGuard?: AcpDriverConfig['evaluateGuard'];
    configOptions: AcpConfigOption[];
    availableModes: AcpModeInfo[];
    permissionMode?: PermissionMode;
    currentModeId?: string;
    currentModelId?: string;
    pendingSystemPrefix?: string;
    onConfigOptionsObserved: (options: AcpConfigOption[]) => void;
    onContextWindowLearned: (modelId: string | undefined, window: number) => void;
    onDisposeCleanup: () => Promise<void>;
  }) {
    this.id = params.sessionId;
    this.harness = params.harness;
    this.capabilities = params.capabilities;
    this.connection = params.connection;
    this.cwd = params.cwd;
    this.rpcTimeoutMs = params.rpcTimeoutMs;
    this.cancelSettleMs = params.cancelSettleMs;
    this.isAntigravity = params.isAntigravity;
    this.hostMachineId = params.hostMachineId;
    this.hardDenyPaths = params.hardDenyPaths;
    this.evaluateGuard = params.evaluateGuard;
    this.configOptions = params.configOptions;
    this.availableModes = params.availableModes;
    this.permissionMode = params.permissionMode ?? 'ask';
    this.currentModeId = params.currentModeId;
    this.currentModelId = params.currentModelId;
    this.pendingSystemPrefix = params.pendingSystemPrefix;
    this.onConfigOptionsObserved = params.onConfigOptionsObserved;
    this.onContextWindowLearned = params.onContextWindowLearned;
    this.onDisposeCleanup = params.onDisposeCleanup;
    this.externalSessionRef = {
      harness: params.harness,
      sessionId: params.sessionId,
      ...(params.hostMachineId ? { hostMachineId: params.hostMachineId } : {}),
      updatedAt: Date.now(),
    };
  }

  getExternalSessionRef(): ExternalSessionRef {
    return this.externalSessionRef;
  }

  getContextUsage(): DriverContextUsage | undefined {
    return this.contextUsage;
  }

  async setModel(_provider: string, id: string): Promise<void> {
    if (this.disposed || !id) return;
    const modelOpt =
      this.configOptions.find((o) => o.category === 'model') ??
      this.configOptions.find((o) => o.id === 'model');
    if (modelOpt?.currentValue === id || this.currentModelId === id) return;

    const configId = modelOpt?.id ?? 'model';
    try {
      const res = await this.connection.rpc.request<{ configOptions?: AcpConfigOption[] }>(
        'session/set_config_option',
        { sessionId: this.id, configId, value: id },
        { timeoutMs: this.rpcTimeoutMs },
      );
      this.currentModelId = id;
      if (Array.isArray(res?.configOptions)) {
        this.applyConfigOptions(res.configOptions);
      }
    } catch (err) {
      // Fall back to legacy `session/set_model` if server doesn't implement `set_config_option`.
      if (err instanceof AcpRpcError && err.code === -32601) {
        await this.connection.rpc.request(
          'session/set_model',
          { sessionId: this.id, modelId: id },
          { timeoutMs: this.rpcTimeoutMs },
        );
        this.currentModelId = id;
        return;
      }
      throw err;
    }
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    if (this.disposed) return;
    const thoughtOpt = this.configOptions.find(
      (o) =>
        (o.category !== undefined && THOUGHT_OPTION_IDS.has(o.category)) ||
        THOUGHT_OPTION_IDS.has(o.id),
    );
    if (!thoughtOpt) return;

    const choices = flattenConfigOptions(thoughtOpt.options);
    const mapped = choices.length > 0 ? mapThinkingLevelToOption(level, choices) : level;
    if (!mapped || thoughtOpt.currentValue === mapped) return;

    const res = await this.connection.rpc.request<{ configOptions?: AcpConfigOption[] }>(
      'session/set_config_option',
      { sessionId: this.id, configId: thoughtOpt.id, value: mapped },
      { timeoutMs: this.rpcTimeoutMs },
    );
    if (Array.isArray(res?.configOptions)) {
      this.applyConfigOptions(res.configOptions);
    } else {
      thoughtOpt.currentValue = mapped;
    }
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    if (this.disposed) return;
    const modeOpt =
      this.configOptions.find((o) => o.category === 'mode') ??
      this.configOptions.find((o) => o.id === 'mode');
    const modeOptionIds = modeOpt ? flattenConfigOptions(modeOpt.options).map((o) => o.value) : [];
    const availableIds =
      this.availableModes.length > 0 ? this.availableModes.map((m) => m.id) : modeOptionIds;
    const targetModeId = mapPermissionModeToAcpMode(mode, availableIds);
    const effectiveCurrentModeId = this.currentModeId ?? modeOpt?.currentValue;

    if (!targetModeId || effectiveCurrentModeId === targetModeId) {
      this.permissionMode = mode;
      return;
    }

    // Fail closed immediately when leaving `'full'` mode, but wait for the
    // server to accept the mode switch before promoting into `'full'`.
    if (mode !== 'full' && this.permissionMode === 'full') {
      this.permissionMode = mode;
    }

    const syncAppliedMode = (appliedModeId: string, nextConfigOptions?: AcpConfigOption[]) => {
      this.currentModeId = appliedModeId;
      if (Array.isArray(nextConfigOptions)) {
        this.applyConfigOptions(nextConfigOptions);
      } else if (modeOpt) {
        modeOpt.currentValue = appliedModeId;
      }
      this.permissionMode = mode;
    };

    const preferConfigOption = this.availableModes.length === 0 && modeOpt !== undefined;

    if (preferConfigOption && modeOpt) {
      try {
        const res = await this.connection.rpc.request<{ configOptions?: AcpConfigOption[] }>(
          'session/set_config_option',
          { sessionId: this.id, configId: modeOpt.id, value: targetModeId },
          { timeoutMs: this.rpcTimeoutMs },
        );
        syncAppliedMode(targetModeId, res?.configOptions);
        return;
      } catch (err) {
        if (!(err instanceof AcpRpcError && err.code === -32601)) throw err;
      }
    }

    try {
      await this.connection.rpc.request(
        'session/set_mode',
        { sessionId: this.id, modeId: targetModeId },
        { timeoutMs: this.rpcTimeoutMs },
      );
      syncAppliedMode(targetModeId);
    } catch (err) {
      if (err instanceof AcpRpcError && err.code === -32601) {
        if (modeOpt) {
          const res = await this.connection.rpc.request<{ configOptions?: AcpConfigOption[] }>(
            'session/set_config_option',
            { sessionId: this.id, configId: modeOpt.id, value: targetModeId },
            { timeoutMs: this.rpcTimeoutMs },
          );
          syncAppliedMode(targetModeId, res?.configOptions);
        } else {
          this.permissionMode = mode;
        }
        return;
      }
      throw err;
    }
  }

  steer(text: string, images?: ChatImageInput[]): boolean {
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted || turn.settled) {
      return false;
    }
    const promptBlocks = this.buildPromptBlocks(text, images, false);
    const steerPromise = this.trackPromptCall(
      turn,
      this.connection.rpc.request<AcpPromptResponse>('session/prompt', {
        sessionId: this.id,
        prompt: promptBlocks,
      }),
    );
    void steerPromise;
    return true;
  }

  async runTurn(input: DriverTurnInput): Promise<DriverTurnResult> {
    if (this.disposed) {
      return {
        finalText: '',
        stopReason: 'error',
        errorMessage: 'ACP session has been disposed',
        externalSession: this.externalSessionRef,
      };
    }

    if (this.activeTurn) {
      throw new Error(`ACP session "${this.id}" already has an active turn`);
    }

    this.externalSessionRef = {
      ...this.externalSessionRef,
      updatedAt: Date.now(),
    };
    input.callbacks.onSessionRef?.(this.externalSessionRef);

    if (input.signal.aborted) {
      return {
        finalText: '',
        stopReason: 'aborted',
        externalSession: this.externalSessionRef,
      };
    }

    const usedPrefix = this.pendingSystemPrefix;
    const promptBlocks = this.buildPromptBlocks(input.prompt, input.images, true);
    if (usedPrefix !== undefined) {
      this.pendingSystemPrefix = undefined;
    }

    let triggerAbort!: () => void;
    const abortPromise = new Promise<void>((resolve) => {
      triggerAbort = resolve;
    });

    const turn: ActiveTurnState = {
      turnId: input.turnId,
      callbacks: input.callbacks,
      finalText: '',
      finalThinking: '',
      aborted: false,
      settled: false,
      hasActivity: false,
      tools: new Map(),
      pendingPrompts: new Set(),
      usageUpdatedFromPrompt: false,
      turnCostBaselineUsd: this.cumulativeCostUsd,
      abortPromise,
      triggerAbort,
    };
    this.activeTurn = turn;

    let cancelTimer: ReturnType<typeof setTimeout> | undefined;
    let resolveCancelFallback: (() => void) | undefined;
    const cancelFallbackPromise = new Promise<'cancel_timeout'>((resolve) => {
      resolveCancelFallback = () => resolve('cancel_timeout');
    });
    turn.forceCancel = resolveCancelFallback;

    const onAbort = () => {
      if (turn.settled || turn.aborted) return;
      turn.aborted = true;
      turn.triggerAbort();
      this.connection.rpc.notify('session/cancel', { sessionId: this.id });
      cancelTimer = setTimeout(() => {
        resolveCancelFallback?.();
      }, this.cancelSettleMs);
      cancelTimer.unref?.();
    };

    input.signal.addEventListener('abort', onAbort, { once: true });

    this.trackPromptCall(
      turn,
      this.connection.rpc.request<AcpPromptResponse>('session/prompt', {
        sessionId: this.id,
        prompt: promptBlocks,
      }),
    );

    const drainPrompts = async (): Promise<
      { kind: 'done'; response: AcpPromptResponse | undefined } | { kind: 'error'; error: unknown }
    > => {
      let finalResponse: AcpPromptResponse | undefined;
      let lastError: unknown;
      while (turn.pendingPrompts.size > 0) {
        const batch = [...turn.pendingPrompts];
        const outcomes = await Promise.all(batch);
        for (let i = 0; i < batch.length; i++) {
          turn.pendingPrompts.delete(batch[i]);
          const outcome = outcomes[i];
          if (outcome.ok) {
            const val = outcome.value;
            if (val) {
              if (
                !finalResponse ||
                val.stopReason !== undefined ||
                val.usage !== undefined ||
                val._meta !== undefined
              ) {
                finalResponse = val;
              }
              const promptUsage = extractPromptUsage(val);
              if (promptUsage) {
                turn.usage = mergeUsage(turn.usage, promptUsage);
                turn.usageUpdatedFromPrompt = true;
              }
            }
          } else {
            lastError = outcome.error;
          }
        }
      }
      if (!finalResponse && lastError !== undefined) {
        return { kind: 'error', error: lastError };
      }
      return { kind: 'done', response: finalResponse };
    };

    try {
      const raceResult = await Promise.race([drainPrompts(), cancelFallbackPromise]);
      turn.settled = true;

      if (raceResult === 'cancel_timeout' || turn.aborted) {
        // Restore fallback system prompt prefix if nothing ran before cancellation.
        if (usedPrefix !== undefined && !turn.hasActivity) {
          this.pendingSystemPrefix = usedPrefix;
        }
        return this.finalizeTurnResult(turn, 'aborted');
      }

      if (raceResult.kind === 'error') {
        if (usedPrefix !== undefined && !turn.hasActivity) {
          this.pendingSystemPrefix = usedPrefix;
        }
        const message =
          raceResult.error instanceof Error ? raceResult.error.message : String(raceResult.error);
        return this.finalizeTurnResult(turn, 'error', message);
      }

      const response = raceResult.response;
      if (turn.usage && turn.usageUpdatedFromPrompt) {
        turn.callbacks.onUsage?.(turn.usage);
      }

      const rawStop = response?.stopReason;
      if (rawStop === 'cancelled') {
        return this.finalizeTurnResult(turn, 'aborted');
      }
      if (rawStop === 'max_tokens' || rawStop === 'max_turn_requests') {
        return this.finalizeTurnResult(turn, 'length');
      }
      if (rawStop === 'refusal') {
        const reason =
          asNonEmptyString(response?.errorMessage) ??
          (isRecord(response?._meta) ? asNonEmptyString(response._meta.reason) : undefined) ??
          asNonEmptyString(turn.finalText.trim()) ??
          'Request refused by agent';
        return this.finalizeTurnResult(turn, 'refusal', reason);
      }

      if (this.isAntigravity && (rawStop === undefined || rawStop === 'end_turn')) {
        const execError = detectAntigravityExecutorError(turn.finalText);
        if (execError) {
          return this.finalizeTurnResult(turn, 'error', execError);
        }
      }

      if (rawStop === undefined || rawStop === 'end_turn' || rawStop === 'stop') {
        return this.finalizeTurnResult(turn, 'stop');
      }

      return this.finalizeTurnResult(
        turn,
        'error',
        asNonEmptyString(response?.errorMessage) ?? `Unexpected ACP stopReason: ${rawStop}`,
      );
    } finally {
      turn.settled = true;
      if (cancelTimer) clearTimeout(cancelTimer);
      input.signal.removeEventListener('abort', onAbort);
      if (this.activeTurn === turn) {
        this.activeTurn = null;
      }
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    if (this.activeTurn && !this.activeTurn.settled) {
      this.activeTurn.aborted = true;
      this.activeTurn.settled = true;
      this.activeTurn.triggerAbort();
      this.activeTurn.forceCancel?.();
      this.connection.rpc.notify('session/cancel', { sessionId: this.id });
    }

    if (this.connection.caps.sessionClose && !this.connection.rpc.isClosed) {
      try {
        await this.connection.rpc.request(
          'session/close',
          { sessionId: this.id },
          { timeoutMs: DEFAULT_SESSION_CLOSE_TIMEOUT_MS },
        );
      } catch {
        // Best-effort remote session close.
      }
    }

    await this.onDisposeCleanup();
  }

  // Called by the driver's notification dispatcher for this sessionId.
  handleSessionUpdate(update: Record<string, unknown>): void {
    const kind = asNonEmptyString(update.sessionUpdate ?? update.type);
    if (!kind) return;

    if (kind === 'config_option_update') {
      if (Array.isArray(update.configOptions)) {
        this.applyConfigOptions(update.configOptions as AcpConfigOption[]);
      }
      return;
    }

    if (kind === 'current_mode_update') {
      const nextMode = asNonEmptyString(update.currentModeId ?? update.modeId);
      if (nextMode) {
        this.currentModeId = nextMode;
        const modeOpt =
          this.configOptions.find((o) => o.category === 'mode') ??
          this.configOptions.find((o) => o.id === 'mode');
        if (modeOpt) modeOpt.currentValue = nextMode;
      }
      return;
    }

    const turn = this.activeTurn;
    if (!turn || turn.settled) return;

    switch (kind) {
    case 'agent_message_chunk':
    case 'agent_message': {
      const text = extractTextContent(update.content ?? update.text);
      if (text) {
        turn.hasActivity = true;
        turn.finalText += text;
        turn.callbacks.onTextDelta(text);
      }
      return;
    }

    case 'agent_thought_chunk':
    case 'agent_thought': {
      const text = extractTextContent(update.content ?? update.text);
      if (text) {
        turn.hasActivity = true;
        turn.finalThinking += text;
        turn.callbacks.onThinkingDelta(text);
      }
      return;
    }

    case 'tool_call': {
      turn.hasActivity = true;
      this.handleToolCall(turn, update, true);
      return;
    }

    case 'tool_call_update': {
      turn.hasActivity = true;
      this.handleToolCall(turn, update, false);
      return;
    }

    case 'usage_update': {
      this.handleUsageUpdate(turn, update);
      return;
    }

    default:
      return;
    }
  }

  // Called by the driver's request dispatcher for `session/request_permission`.
  async handlePermissionRequest(
    params: Record<string, unknown>,
    rpcId: JsonRpcId,
  ): Promise<{ outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }> {
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted || turn.settled) {
      return { outcome: { outcome: 'cancelled' } };
    }

    const toolCall = isRecord(params.toolCall) ? params.toolCall : {};
    const options = Array.isArray(params.options)
      ? params.options
        .filter(isRecord)
        .map((o) => ({
          optionId: asNonEmptyString(o.optionId) ?? '',
          name: asNonEmptyString(o.name) ?? '',
          kind: asNonEmptyString(o.kind) ?? '',
        }))
        .filter((o) => o.optionId.length > 0)
      : [];

    const toolName = extractToolName(toolCall);
    const toolInput = toolCall.rawInput ?? toolCall.input;

    if (this.evaluateGuard) {
      const verdict = this.evaluateGuard({
        toolName,
        input: toolInput,
        cwd: this.cwd,
        extraDenyPaths: this.hardDenyPaths,
      });
      if (verdict.decision === 'deny') {
        return this.selectRejectionOption(options);
      }
    }

    if (this.permissionMode === 'full') {
      const allowOption = this.selectAllowOption(options, false);
      if (allowOption) {
        return { outcome: { outcome: 'selected', optionId: allowOption.optionId } };
      }
    }

    const req: DriverApprovalRequest = {
      requestId: String(rpcId),
      toolCallId: asNonEmptyString(toolCall.toolCallId ?? toolCall.id),
      toolName,
      title: asNonEmptyString(toolCall.title) ?? toolName,
      description: asNonEmptyString(toolCall.description),
      input: toolInput,
      kind: mapPermissionKind(asNonEmptyString(toolCall.kind)),
    };

    const approvalOrAbort = await Promise.race([
      turn.callbacks
        .requestApproval(req)
        .then((decision) => ({ kind: 'decision' as const, decision })),
      turn.abortPromise.then(() => ({ kind: 'aborted' as const })),
    ]);
    if (
      approvalOrAbort.kind === 'aborted' ||
      turn.aborted ||
      turn.settled ||
      approvalOrAbort.decision.stopped
    ) {
      return { outcome: { outcome: 'cancelled' } };
    }
    const decision = approvalOrAbort.decision;

    if (decision.approved) {
      const wantsAlways =
        decision.scope === 'session' || decision.scope === 'chat' || decision.scope === 'project';
      const chosen = this.selectAllowOption(options, wantsAlways) ?? options[0];
      if (chosen) {
        return { outcome: { outcome: 'selected', optionId: chosen.optionId } };
      }
      return { outcome: { outcome: 'cancelled' } };
    }

    return this.selectRejectionOption(options);
  }

  // Called by the driver's request dispatcher for ACP elicitation / ask_question requests.
  async handleElicitationRequest(
    params: Record<string, unknown>,
    rpcId: JsonRpcId,
  ): Promise<{ action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }> {
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted || turn.settled) {
      return { action: 'cancel' };
    }

    const questions = parseElicitationQuestions(params);
    const title =
      asNonEmptyString(params.title) ?? asNonEmptyString(params.message) ?? 'Agent question';

    const req: DriverApprovalRequest = {
      requestId: String(rpcId),
      toolCallId: asNonEmptyString(params.toolCallId),
      toolName: 'ask_question',
      title,
      description: asNonEmptyString(params.message),
      input: params,
      kind: 'question',
      ...(questions ? { questions } : {}),
    };

    const approvalOrAbort = await Promise.race([
      turn.callbacks
        .requestApproval(req)
        .then((decision) => ({ kind: 'decision' as const, decision })),
      turn.abortPromise.then(() => ({ kind: 'aborted' as const })),
    ]);
    if (
      approvalOrAbort.kind === 'aborted' ||
      turn.aborted ||
      turn.settled ||
      approvalOrAbort.decision.stopped
    ) {
      return { action: 'cancel' };
    }
    const decision = approvalOrAbort.decision;
    if (!decision.approved) {
      return { action: 'decline' };
    }

    const content = buildElicitationAcceptContent(params, decision);
    return { action: 'accept', content };
  }

  private selectAllowOption(
    options: ReadonlyArray<{ optionId: string; name: string; kind: string }>,
    wantsAlways: boolean,
  ): { optionId: string; name: string; kind: string } | undefined {
    const preferredOrder = wantsAlways
      ? ['allow_always', 'allow_once']
      : ['allow_once', 'allow_always'];
    for (const kind of preferredOrder) {
      const match = options.find((o) => o.kind === kind);
      if (match) return match;
    }
    return options.find((o) => o.kind.startsWith('allow'));
  }

  private selectRejectionOption(
    options: ReadonlyArray<{ optionId: string; name: string; kind: string }>,
  ): { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } } {
    const rejectOnce = options.find((o) => o.kind === 'reject_once');
    if (rejectOnce) {
      return { outcome: { outcome: 'selected', optionId: rejectOnce.optionId } };
    }
    const rejectAlways = options.find((o) => o.kind === 'reject_always');
    if (rejectAlways) {
      return { outcome: { outcome: 'selected', optionId: rejectAlways.optionId } };
    }
    const anyReject = options.find((o) => o.kind.startsWith('reject'));
    if (anyReject) {
      return { outcome: { outcome: 'selected', optionId: anyReject.optionId } };
    }
    return { outcome: { outcome: 'cancelled' } };
  }

  private handleToolCall(
    turn: ActiveTurnState,
    update: Record<string, unknown>,
    isInitial: boolean,
  ): void {
    const id = asNonEmptyString(update.toolCallId ?? update.id) ?? `tool_${turn.tools.size + 1}`;
    let tracked = turn.tools.get(id);
    const name = extractToolName(update);
    const input =
      update.rawInput ??
      update.input ??
      (Array.isArray(update.locations) ? { locations: update.locations } : {});

    if (!tracked) {
      tracked = { id, name, ended: false, emittedDiffs: new Set() };
      turn.tools.set(id, tracked);
      turn.callbacks.onToolStart({ id, name, input });
    } else if (isInitial && name !== 'tool') {
      tracked.name = name;
    } else if (
      (isRecord(update._meta) &&
        (asNonEmptyString(update._meta.toolName) ?? asNonEmptyString(update._meta.name))) ||
      asNonEmptyString(update.name) ||
      ((tracked.name === 'tool' || tracked.name === 'other') && asNonEmptyString(update.title))
    ) {
      tracked.name = name;
    }

    const diffs = extractDiffsFromContent(update.content);
    for (const diff of diffs) {
      const dedupeKey = `${diff.path ?? ''}\0${diff.unifiedDiff}`;
      if (!tracked.emittedDiffs.has(dedupeKey)) {
        tracked.emittedDiffs.add(dedupeKey);
        tracked.lastDiff = diff.unifiedDiff;
        turn.callbacks.onDiff?.(diff);
      }
    }

    const status = asNonEmptyString(update.status);
    const isTerminal =
      status === 'completed' || status === 'failed' || status === 'error' || status === 'cancelled';

    if (isTerminal) {
      if (!tracked.ended) {
        tracked.ended = true;
        const output = update.rawOutput ?? extractToolContentOutput(update.content) ?? null;
        turn.callbacks.onToolEnd({
          id,
          name: tracked.name,
          output,
          isError: status === 'failed' || status === 'error',
          ...(tracked.lastDiff ? { diff: tracked.lastDiff } : {}),
        });
      }
      return;
    }

    if (!isInitial) {
      const partialResult =
        update.rawOutput ??
        extractToolContentOutput(update.content) ??
        (status || update.title ? { status, title: update.title } : undefined);
      if (partialResult !== undefined) {
        turn.callbacks.onToolUpdate?.({
          id,
          name: tracked.name,
          partialResult,
        });
      }
    }
  }

  private handleUsageUpdate(turn: ActiveTurnState, update: Record<string, unknown>): void {
    const used = asNumber(update.used);
    const size = asNumber(update.size);
    if (used !== undefined && size !== undefined && size > 0) {
      const percent = Math.min(100, Math.round((used / size) * 1000) / 10);
      this.contextUsage = { tokens: used, contextWindow: size, percent };
      this.onContextWindowLearned(this.currentModelId, size);
      turn.callbacks.onContextUsage?.(this.contextUsage);
    }

    let deltaCostUsd: number | undefined;
    if (isRecord(update.cost)) {
      const amount = asNumber(update.cost.amount);
      const currency = asNonEmptyString(update.cost.currency);
      if (amount !== undefined && (!currency || currency.toUpperCase() === 'USD')) {
        if (amount >= this.cumulativeCostUsd) {
          this.cumulativeCostUsd = amount;
        }
        deltaCostUsd = Math.max(0, this.cumulativeCostUsd - turn.turnCostBaselineUsd);
      }
    }

    const tokenUsage =
      extractUsageObject(update) ??
      (isRecord(update._meta) && isRecord(update._meta.antigravity)
        ? extractUsageObject(update._meta.antigravity.turnUsage)
        : undefined);

    if (tokenUsage || deltaCostUsd !== undefined) {
      const combined: DriverUsage = {
        inputTokens: tokenUsage?.inputTokens ?? turn.usage?.inputTokens ?? 0,
        outputTokens: tokenUsage?.outputTokens ?? turn.usage?.outputTokens ?? 0,
        ...(tokenUsage?.cacheReadTokens !== undefined
          ? { cacheReadTokens: tokenUsage.cacheReadTokens }
          : {}),
        ...(tokenUsage?.cacheWriteTokens !== undefined
          ? { cacheWriteTokens: tokenUsage.cacheWriteTokens }
          : {}),
        ...(tokenUsage?.thinkingTokens !== undefined
          ? { thinkingTokens: tokenUsage.thinkingTokens }
          : {}),
        ...(tokenUsage?.totalTokens !== undefined ? { totalTokens: tokenUsage.totalTokens } : {}),
        ...(deltaCostUsd !== undefined ? { costUsd: deltaCostUsd } : {}),
      };
      turn.usage = mergeUsage(turn.usage, combined);
      turn.callbacks.onUsage?.(turn.usage);
    }
  }

  private applyConfigOptions(options: AcpConfigOption[]): void {
    this.configOptions = options;
    const modelOpt =
      options.find((o) => o.category === 'model') ?? options.find((o) => o.id === 'model');
    if (modelOpt?.currentValue) {
      this.currentModelId = modelOpt.currentValue;
    }
    const modeOpt =
      options.find((o) => o.category === 'mode') ?? options.find((o) => o.id === 'mode');
    if (modeOpt?.currentValue) {
      this.currentModeId = modeOpt.currentValue;
    }
    this.onConfigOptionsObserved(options);
  }

  private buildPromptBlocks(
    prompt: string,
    images: ChatImageInput[] | undefined,
    includePendingPrefix: boolean,
  ): AcpContentBlock[] {
    const text =
      includePendingPrefix && this.pendingSystemPrefix
        ? `<instructions>\n${this.pendingSystemPrefix}\n</instructions>\n\n${prompt}`
        : prompt;

    const blocks: AcpContentBlock[] = [{ type: 'text', text }];
    if (images && images.length > 0 && this.connection.caps.promptImage) {
      for (const img of images) {
        blocks.push({
          type: 'image',
          data: img.data,
          mimeType: img.mimeType,
        });
      }
    }
    return blocks;
  }

  private trackPromptCall(
    turn: ActiveTurnState,
    promise: Promise<AcpPromptResponse>,
  ): Promise<SettledPromptOutcome> {
    const wrapped: Promise<SettledPromptOutcome> = promise.then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    );
    turn.pendingPrompts.add(wrapped);
    return wrapped;
  }

  private finalizeTurnResult(
    turn: ActiveTurnState,
    stopReason: NonNullable<DriverTurnResult['stopReason']>,
    errorMessage?: string,
  ): DriverTurnResult {
    return {
      finalText: turn.finalText,
      ...(turn.finalThinking ? { finalThinking: turn.finalThinking } : {}),
      ...(turn.usage ? { usage: turn.usage } : {}),
      stopReason,
      ...(errorMessage ? { errorMessage } : {}),
      externalSession: this.externalSessionRef,
    };
  }
}

export function createAcpDriver(config: AcpDriverConfig): AgentDriver {
  const displayName = config.name ?? harnessDisplayName(config.id);
  const isAntigravity = config.isAntigravity ?? config.id === 'antigravity';
  const processMode = config.processMode ?? 'shared';
  const initTimeoutMs = config.initTimeoutMs ?? DEFAULT_INIT_TIMEOUT_MS;
  const rpcTimeoutMs = config.rpcTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const cancelSettleMs = config.cancelSettleMs ?? DEFAULT_CANCEL_SETTLE_MS;

  const baseCapabilities: AgentDriverCapabilities = {
    steer: true,
    images: true,
    compact: false,
    nativeTools: true,
    mcpBridge: true,
    customApprovalCards: true,
    resumableFromRunLog: true,
    supportsPermissionModes: true,
  };

  let sharedConnectionPromise: Promise<AcpConnection> | null = null;
  const dedicatedConnections = new Set<AcpConnection>();
  const inFlightDedicatedSpawns = new Set<Promise<AcpConnection>>();
  let driverDisposed = false;
  let lastInitResult: AcpInitializeResult | undefined;
  let discoveredModels: ModelInfo[] | undefined;
  const knownContextWindows = new Map<string, number>();
  const probedModelsCache = new Map<string, { models: ModelInfo[]; fetchedAt: number }>();
  const lastAuthSummaryByBinary = new Map<string, string>();
  let lastProbedBinaryPath: string | undefined;
  let unscopedSessionModels: { models: ModelInfo[]; fetchedAt: number } | undefined;

  const modelCacheKey = (binaryPath: string, authSummary?: string): string =>
    `${binaryPath}\0${authSummary ?? ''}`;

  const syncProbedModelsCache = (models: readonly ModelInfo[], allowCacheSync = true): void => {
    if (!allowCacheSync || models.length === 0) return;
    const entry = { models: [...models], fetchedAt: Date.now() };
    if (!lastProbedBinaryPath) {
      unscopedSessionModels = entry;
      return;
    }
    unscopedSessionModels = undefined;
    const authSummary = lastAuthSummaryByBinary.get(lastProbedBinaryPath);
    probedModelsCache.set(modelCacheKey(lastProbedBinaryPath, authSummary), entry);
  };

  const updateModelsFromConfigOptions = (
    options: readonly AcpConfigOption[] | undefined,
    supportsImages: boolean,
    allowCacheSync = true,
  ): void => {
    const parsed = parseAcpModelsFromConfigOptions(options, {
      harness: config.id,
      harnessName: displayName,
      supportsImages,
      knownContextWindows,
    });
    if (parsed.length > 0) {
      discoveredModels = parsed;
      syncProbedModelsCache(parsed, allowCacheSync);
    }
  };

  const updateLearnedContextWindow = (modelId: string | undefined, contextWindow: number): void => {
    if (!modelId || contextWindow <= 0) return;
    knownContextWindows.set(modelId, contextWindow);
    if (discoveredModels) {
      discoveredModels = discoveredModels.map((m) =>
        m.id === modelId ? { ...m, contextWindow } : m,
      );
      syncProbedModelsCache(discoveredModels);
    }
  };

  const spawnAndInitialize = async (
    envOverrides?: Record<string, string>,
    cwdOverride?: string,
  ): Promise<AcpConnection> => {
    const mergedEnv = scrubHarnessEnv(process.env, {
      ...config.env,
      ...envOverrides,
    });

    const rpc = AcpRpcClient.spawn(config.command, config.args ?? [], {
      cwd: cwdOverride ?? config.cwd,
      env: mergedEnv,
      closeGraceMs: config.closeGraceMs,
    });

    const sessions = new Map<string, AcpSessionImpl>();

    rpc.onNotification((method, params) => {
      if (method !== 'session/update' || !isRecord(params)) return;
      const sid = asNonEmptyString(params.sessionId);
      const update = isRecord(params.update) ? params.update : undefined;
      if (!sid || !update) return;
      const sess = sessions.get(sid);
      sess?.handleSessionUpdate(update);
    });

    rpc.onRequest(async (method, params, id) => {
      if (method === 'session/request_permission') {
        const rec = isRecord(params) ? params : {};
        const sid = asNonEmptyString(rec.sessionId);
        const sess = sid ? sessions.get(sid) : undefined;
        if (!sess) {
          return { outcome: { outcome: 'cancelled' } };
        }
        return sess.handlePermissionRequest(rec, id);
      }

      if (isElicitationMethod(method)) {
        const rec = isRecord(params) ? params : {};
        const sid = asNonEmptyString(rec.sessionId);
        const sess = sid ? sessions.get(sid) : undefined;
        if (!sess) {
          return { action: 'cancel' };
        }
        return sess.handleElicitationRequest(rec, id);
      }

      throw new AcpRpcError(`Method not supported: ${method}`, -32601);
    });

    let initResult: AcpInitializeResult;
    try {
      initResult = await rpc.request<AcpInitializeResult>(
        'initialize',
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
            auth: { terminal: true },
            session: { notices: {} },
          },
          clientInfo: config.clientInfo ?? DEFAULT_CLIENT_INFO,
        },
        { timeoutMs: initTimeoutMs },
      );
    } catch (err) {
      await rpc.close();
      throw err;
    }

    lastInitResult = initResult;
    const caps = normalizeCapabilities(initResult, isAntigravity);

    const conn: AcpConnection = {
      rpc,
      initResult,
      caps,
      sessions,
      dispose: async () => {
        dedicatedConnections.delete(conn);
        await rpc.close();
      },
    };

    return conn;
  };

  const getConnection = async (
    opts: DriverSessionOptions,
  ): Promise<{ connection: AcpConnection; dedicated: boolean }> => {
    const hasCustomEnv = Boolean(opts.env && Object.keys(opts.env).length > 0);
    if (processMode === 'per-session' || hasCustomEnv) {
      const spawnPromise = spawnAndInitialize(opts.env, opts.cwd);
      inFlightDedicatedSpawns.add(spawnPromise);
      try {
        const connection = await spawnPromise;
        if (driverDisposed) {
          await connection.dispose();
          throw new Error(`Driver "${config.id}" was disposed during session startup`);
        }
        dedicatedConnections.add(connection);
        return { connection, dedicated: true };
      } finally {
        inFlightDedicatedSpawns.delete(spawnPromise);
      }
    }

    if (!sharedConnectionPromise) {
      const created = spawnAndInitialize(undefined, config.cwd).then(
        (conn) => {
          conn.rpc.onExit(() => {
            if (sharedConnectionPromise === created) {
              sharedConnectionPromise = null;
            }
          });
          return conn;
        },
        (err) => {
          if (sharedConnectionPromise === created) {
            sharedConnectionPromise = null;
          }
          throw err;
        },
      );
      sharedConnectionPromise = created;
    }

    const connection = await sharedConnectionPromise;
    if (connection.rpc.isClosed) {
      sharedConnectionPromise = null;
      return getConnection(opts);
    }
    return { connection, dedicated: false };
  };

  const buildMcpServers = (
    opts: DriverSessionOptions,
    caps: NormalizedCapabilities,
  ): AcpMcpServerEntry[] => {
    const endpoint = opts.mcpEndpoint;
    if (!endpoint) return [];

    if (caps.mcpHttp) {
      return [
        {
          type: 'http',
          name: endpoint.name,
          url: endpoint.url,
          headers: [{ name: 'Authorization', value: `Bearer ${endpoint.token}` }],
          ...(endpoint.eager ? { eager: true } : {}),
        },
      ];
    }

    if (config.stdioMcpBridge) {
      return [
        {
          name: endpoint.name,
          command: config.stdioMcpBridge.command,
          args: [...config.stdioMcpBridge.args],
          env: [
            {
              name: config.stdioMcpBridge.urlEnvVar ?? 'CONSTRUCTIVE_MCP_BRIDGE_URL',
              value: endpoint.url,
            },
            {
              name: config.stdioMcpBridge.tokenEnvVar ?? 'CONSTRUCTIVE_MCP_BRIDGE_TOKEN',
              value: endpoint.token,
            },
          ],
        },
      ];
    }

    return [];
  };

  const buildOpenParams = (
    opts: DriverSessionOptions,
    caps: NormalizedCapabilities,
    includeHandoff: boolean,
  ): { params: Record<string, unknown>; fallbackPrefix?: string } => {
    const mcpServers = buildMcpServers(opts, caps);
    const params: Record<string, unknown> = {
      cwd: opts.cwd,
      mcpServers,
    };

    if (opts.additionalDirs && opts.additionalDirs.length > 0 && caps.additionalDirectories) {
      params.additionalDirectories = [...opts.additionalDirs];
    }

    const antigravityMeta: Record<string, unknown> = {};
    if (isAntigravity && opts.mcpEndpoint) {
      antigravityMeta.eagerMcpServers = [opts.mcpEndpoint.name];
    }

    const combinedSystemPrompt = buildCombinedSystemPrompt(
      opts.systemPromptAppend,
      opts.handoff,
      includeHandoff,
    );

    let fallbackPrefix: string | undefined;
    if (combinedSystemPrompt) {
      if (caps.sessionSystemPromptAppend) {
        params.systemPrompt = {
          mode: 'append',
          content: [{ type: 'text', text: combinedSystemPrompt }],
        };
      } else if (caps.antigravitySystemPromptAppend) {
        antigravityMeta.systemPrompt = { append: combinedSystemPrompt };
      } else {
        fallbackPrefix = combinedSystemPrompt;
      }
    }

    if (Object.keys(antigravityMeta).length > 0) {
      params._meta = { antigravity: antigravityMeta };
    }

    return { params, fallbackPrefix };
  };

  const fallbackModelList = (): ModelInfo[] => {
    const source = config.fallbackModels ?? (isAntigravity ? ANTIGRAVITY_FALLBACK_MODELS : []);
    const provider = harnessProviderId(config.id);
    const supportsImages =
      lastInitResult !== undefined
        ? normalizeCapabilities(lastInitResult, isAntigravity).promptImage
        : isAntigravity;

    return source.map((m) => ({
      provider,
      id: m.id,
      name: m.name,
      harness: config.id,
      harnessName: displayName,
      supportsImages: m.supportsImages ?? supportsImages,
      contextWindow: knownContextWindows.get(m.id) ?? m.contextWindow ?? inferContextWindow(m.id),
    }));
  };

  const listModels = async (): Promise<ModelInfo[]> => {
    if (discoveredModels && discoveredModels.length > 0) {
      return [...discoveredModels];
    }
    return fallbackModelList();
  };

  const refreshModelsForBinary = async (
    binaryPath: string,
    env: Record<string, string | undefined>,
    authSummary?: string,
    opts?: DriverProbeOptions,
  ): Promise<void> => {
    if (!isAntigravity && !config.probeModels) {
      return;
    }
    const binName = path.basename(binaryPath).toLowerCase();
    const canRunCliProbe = isAntigravity && (binName === 'agy' || binName === 'agy.exe');
    // Keep mocked unit tests fast & hermetic unless they explicitly inject `probeModels`
    // or point at an `agy` binary.
    if (!config.probeModels && !canRunCliProbe) {
      return;
    }

    const prevAuthSummary = lastAuthSummaryByBinary.get(binaryPath);
    const normalizedAuthSummary = authSummary ?? '';
    const cacheKey = modelCacheKey(binaryPath, normalizedAuthSummary);
    lastProbedBinaryPath = binaryPath;
    lastAuthSummaryByBinary.set(binaryPath, normalizedAuthSummary);

    const now = Date.now();
    let cached = probedModelsCache.get(cacheKey);
    // If a session discovered live models before the first `probe()`, promote that fresh
    // snapshot into the now-known binary/auth cache key so the initial probe doesn't re-spawn.
    if (!cached && prevAuthSummary === undefined && unscopedSessionModels) {
      const pending = unscopedSessionModels;
      unscopedSessionModels = undefined;
      if (now - pending.fetchedAt < MODEL_PROBE_CACHE_TTL_MS) {
        probedModelsCache.set(cacheKey, pending);
        cached = pending;
      }
    }

    if (!opts?.force && cached && now - cached.fetchedAt < MODEL_PROBE_CACHE_TTL_MS) {
      discoveredModels = [...cached.models];
      return;
    }

    const supportsImages =
      lastInitResult !== undefined
        ? normalizeCapabilities(lastInitResult, isAntigravity).promptImage
        : isAntigravity;

    let models: ModelInfo[] | undefined;
    try {
      models = config.probeModels
        ? await config.probeModels({ binaryPath, env, authSummary })
        : await probeAntigravityCliModels({
          binaryPath,
          env: config.env,
          harness: config.id,
          harnessName: displayName,
          supportsImages,
          knownContextWindows,
        });
    } catch {
      models = undefined;
    }

    if (models && models.length > 0) {
      probedModelsCache.set(cacheKey, { models: [...models], fetchedAt: Date.now() });
      discoveredModels = [...models];
    } else if (cached) {
      discoveredModels = [...cached.models];
    }
  };

  const probe = async (opts?: DriverProbeOptions): Promise<HarnessStatus> => {
    const binaryPath = await resolveExecutablePath(config.command, config.env);
    if (!binaryPath) {
      return {
        id: config.id,
        name: displayName,
        installed: false,
        authState: 'not_installed',
        models: [],
        ...(config.complianceNote ? { complianceNote: config.complianceNote } : {}),
      };
    }

    const mergedEnv: Record<string, string | undefined> = { ...process.env, ...config.env };

    let version = asNonEmptyString(lastInitResult?.agentInfo?.version);
    if (!version) {
      try {
        const { stdout } = await execFileAsync(
          binaryPath,
          [...(config.versionArgs ?? ['--version'])],
          {
            timeout: 5_000,
            env: mergedEnv,
          },
        );
        const firstLine = stdout.trim().split('\n')[0]?.trim();
        if (firstLine) version = firstLine;
      } catch {
        // Binary may not support --version; still treat as installed.
      }
    }

    let authState: HarnessAuthState = 'ready';
    let authSummary: string | undefined;

    if (isAntigravity) {
      const binName = path.basename(binaryPath).toLowerCase();
      if (mergedEnv.GEMINI_API_KEY) {
        authState = 'ready';
        authSummary = 'Gemini API key';
      } else if (mergedEnv.AGY_ADC_AUTH === 'true' || mergedEnv.AGY_ADC_AUTH === '1') {
        authState = 'ready';
        authSummary = 'Vertex ADC';
      } else if (binName === 'agy' || binName === 'agy.exe') {
        try {
          const { stdout, stderr } = await execFileAsync(binaryPath, ['login', '--status'], {
            timeout: 3_000,
            env: mergedEnv,
          });
          const statusText = `${stdout ?? ''}\n${stderr ?? ''}`.trim();
          if (/not\s+(signed|logged)\s+in|unauthenticated/i.test(statusText)) {
            authState = 'unauthenticated';
            authSummary = statusText.split('\n')[0]?.trim();
          } else if (statusText) {
            authState = 'ready';
            authSummary = statusText.split('\n')[0]?.trim();
          }
        } catch (err) {
          const combined = isRecord(err)
            ? `${typeof err.stdout === 'string' ? err.stdout : ''}\n${typeof err.stderr === 'string' ? err.stderr : ''}`.trim()
            : '';
          authState = 'unauthenticated';
          if (combined) {
            authSummary = combined.split('\n')[0]?.trim();
          }
        }
      }
    }

    if (authState === 'ready') {
      await refreshModelsForBinary(binaryPath, mergedEnv, authSummary, opts);
    }

    const models = authState === 'ready' ? await listModels() : [];
    return {
      id: config.id,
      name: displayName,
      installed: true,
      binaryPath,
      ...(version ? { version } : {}),
      authState,
      ...(authSummary ? { authSummary } : {}),
      ...(config.complianceNote ? { complianceNote: config.complianceNote } : {}),
      models,
    };
  };

  const createSession = async (opts: DriverSessionOptions): Promise<AgentDriverSession> => {
    const { connection, dedicated } = await getConnection(opts);
    const { rpc, caps } = connection;

    const canAttemptResume =
      opts.resumeRef?.harness === config.id &&
      Boolean(opts.resumeRef.sessionId) &&
      caps.sessionResume;

    let openResponse: AcpSessionOpenResponse;
    let nativeSessionId: string | undefined;
    let fallbackPrefix: string | undefined;

    try {
      if (canAttemptResume && opts.resumeRef) {
        const resumeBuilt = buildOpenParams(opts, caps, false);
        try {
          openResponse = await rpc.request<AcpSessionOpenResponse>(
            'session/resume',
            {
              sessionId: opts.resumeRef.sessionId,
              ...resumeBuilt.params,
            },
            { timeoutMs: rpcTimeoutMs },
          );
          nativeSessionId = asNonEmptyString(openResponse?.sessionId) ?? opts.resumeRef.sessionId;
          fallbackPrefix = resumeBuilt.fallbackPrefix;
        } catch {
          // Transparently fall back to a fresh `session/new` with handoff context.
          const newBuilt = buildOpenParams(opts, caps, true);
          openResponse = await rpc.request<AcpSessionOpenResponse>('session/new', newBuilt.params, {
            timeoutMs: rpcTimeoutMs,
          });
          nativeSessionId = asNonEmptyString(openResponse?.sessionId);
          fallbackPrefix = newBuilt.fallbackPrefix;
        }
      } else {
        const newBuilt = buildOpenParams(opts, caps, true);
        openResponse = await rpc.request<AcpSessionOpenResponse>('session/new', newBuilt.params, {
          timeoutMs: rpcTimeoutMs,
        });
        nativeSessionId = asNonEmptyString(openResponse?.sessionId);
        fallbackPrefix = newBuilt.fallbackPrefix;
      }

      if (!nativeSessionId) {
        throw new AcpRpcError('ACP server returned session response without sessionId', -32603);
      }
    } catch (err) {
      if (dedicated) {
        await connection.dispose();
      }
      throw err;
    }

    const configOptions = Array.isArray(openResponse.configOptions)
      ? openResponse.configOptions
      : [];
    const availableModes = Array.isArray(openResponse.modes?.availableModes)
      ? openResponse.modes.availableModes
      : [];
    const currentModeId =
      asNonEmptyString(openResponse.modes?.currentModeId) ??
      configOptions.find((o) => o.category === 'mode' || o.id === 'mode')?.currentValue;
    const currentModelId =
      configOptions.find((o) => o.category === 'model' || o.id === 'model')?.currentValue ??
      asNonEmptyString(openResponse.models?.currentModelId);

    const hasSessionAuthOverride = Boolean(
      opts.env && Object.keys(opts.env).some((k) => ANTIGRAVITY_AUTH_ENV_KEYS.has(k.toUpperCase())),
    );
    const allowCacheSync = !hasSessionAuthOverride;

    updateModelsFromConfigOptions(configOptions, caps.promptImage, allowCacheSync);
    if (!discoveredModels || discoveredModels.length === 0) {
      const legacy = parseLegacyAvailableModels(openResponse.models, {
        harness: config.id,
        harnessName: displayName,
        supportsImages: caps.promptImage,
        knownContextWindows,
      });
      if (legacy.length > 0) {
        discoveredModels = legacy;
        syncProbedModelsCache(legacy, allowCacheSync);
      }
    }

    const sessionCapabilities: AgentDriverCapabilities = {
      ...baseCapabilities,
      images: caps.promptImage,
    };

    const session = new AcpSessionImpl({
      sessionId: nativeSessionId,
      harness: config.id,
      capabilities: sessionCapabilities,
      connection,
      cwd: opts.cwd,
      rpcTimeoutMs,
      cancelSettleMs,
      isAntigravity,
      hostMachineId: opts.hostMachineId ?? config.hostMachineId,
      hardDenyPaths: opts.hardDenyPaths,
      evaluateGuard: config.evaluateGuard,
      configOptions,
      availableModes,
      permissionMode: opts.permissionMode ?? 'ask',
      currentModeId,
      currentModelId,
      pendingSystemPrefix: fallbackPrefix,
      onConfigOptionsObserved: (nextOptions) => {
        updateModelsFromConfigOptions(nextOptions, caps.promptImage, allowCacheSync);
      },
      onContextWindowLearned: updateLearnedContextWindow,
      onDisposeCleanup: async () => {
        connection.sessions.delete(nativeSessionId);
        if (dedicated) {
          await connection.dispose();
        }
      },
    });

    connection.sessions.set(nativeSessionId, session);

    try {
      if (opts.model?.id) {
        try {
          await session.setModel(opts.model.provider, opts.model.id);
        } catch (modelErr) {
          // A fallback model ID cached before server configOptions arrived may not
          // exist on this server version; keep the session open on the server default.
          if (discoveredModels && discoveredModels.some((m) => m.id === opts.model?.id)) {
            throw modelErr;
          }
        }
      }
      if (opts.thinkingLevel) {
        await session.setThinkingLevel(opts.thinkingLevel);
      }
      if (opts.permissionMode) {
        await session.setPermissionMode(opts.permissionMode);
      }
    } catch (err) {
      await session.dispose();
      throw err;
    }

    return session;
  };

  const dispose = async (): Promise<void> => {
    driverDisposed = true;
    const cleanups: Promise<void>[] = [];

    for (const pending of [...inFlightDedicatedSpawns]) {
      cleanups.push(pending.then((conn) => conn.dispose()).catch(() => {}));
    }

    const shared = sharedConnectionPromise;
    sharedConnectionPromise = null;
    if (shared) {
      cleanups.push(
        shared
          .then(async (conn) => {
            const active = [...conn.sessions.values()];
            await Promise.allSettled(active.map((s) => s.dispose()));
            await conn.dispose();
          })
          .catch(() => {}),
      );
    }

    for (const conn of [...dedicatedConnections]) {
      cleanups.push(
        (async () => {
          const active = [...conn.sessions.values()];
          await Promise.allSettled(active.map((s) => s.dispose()));
          await conn.dispose();
        })().catch(() => {}),
      );
    }

    await Promise.all(cleanups);
  };

  return {
    id: config.id,
    name: displayName,
    capabilities: baseCapabilities,
    probe,
    listModels,
    createSession,
    dispose,
  };
}

export function createAntigravityDriver(opts: AntigravityDriverOptions = {}): AgentDriver {
  const args = opts.args
    ? [...opts.args]
    : [
      'acp',
      '--process-per-session',
      ...(opts.sandbox ? ['--sandbox'] : []),
      ...(opts.addDirs ?? []).flatMap((dir) => ['--add-dir', dir]),
    ];

  return createAcpDriver({
    id: 'antigravity',
    name: harnessDisplayName('antigravity'),
    command: opts.binaryPath ?? 'agy',
    args,
    cwd: opts.cwd,
    env: opts.env,
    processMode: opts.processMode ?? 'shared',
    isAntigravity: true,
    initTimeoutMs: opts.initTimeoutMs,
    rpcTimeoutMs: opts.rpcTimeoutMs,
    cancelSettleMs: opts.cancelSettleMs,
    closeGraceMs: opts.closeGraceMs,
    hostMachineId: opts.hostMachineId,
    evaluateGuard: opts.evaluateGuard,
    probeModels: opts.probeModels,
    fallbackModels: ANTIGRAVITY_FALLBACK_MODELS,
  });
}

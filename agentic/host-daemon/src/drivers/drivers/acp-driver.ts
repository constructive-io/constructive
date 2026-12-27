// Native ACP v1 client driver for Google Antigravity (`agy acp --process-per-session`)
// and generic ACP Registry agents. Native built-in tools stay ON; Constructive's tools
// are injected via loopback MCP and instructions via ACP `systemPrompt` or
// `_meta.antigravity.systemPrompt.append`.

import path from 'node:path';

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
import { AcpRpcClient, AcpRpcError, type AcpRpcSpawnOptions, type JsonRpcId } from './acp-rpc.js';
import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  combineSystemPrompt,
  defined,
  errorMessage,
  execWithTimeout,
  hasEnvKeyMatch,
  isPersistentApprovalScope,
  isRecord,
  normalizeApprovalQuestions,
  resolveExecutablePath,
  spawnWithGracefulKill,
} from './cli-probe-utils.js';
import {
  buildHarnessStatus,
  buildTurnResult,
  makeExternalSessionRef,
  notInstalledStatus,
  probeCliVersion,
  STANDARD_DRIVER_CAPABILITIES,
} from './driver-shared.js';
import { ModelProbeCache } from './model-probe-cache.js';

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
const ANTIGRAVITY_MODEL_PROBE_TIMEOUT_MS = 3_000;
const ANTIGRAVITY_MODEL_PROBE_KILL_GRACE_MS = 500;
const ANTIGRAVITY_MODEL_PROBE_MAX_BUFFER = 2 * 1024 * 1024;
const ANTIGRAVITY_AUTH_ENV_KEYS = new Set(['GEMINI_API_KEY', 'AGY_ADC_AUTH']);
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
const ELICITATION_METHODS = new Set([
  'elicitation/create',
  'session/elicit',
  'session/request_elicitation',
  'session/ask_question',
]);
const PERMISSION_MODE_CANDIDATES: Record<PermissionMode, readonly string[]> = {
  ask: ['default', 'ask', 'manual'],
  workspace: ['accept-edits', 'acceptEdits', 'workspace'],
  full: ['auto', 'bypassPermissions', 'bypass', 'full'],
};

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
  promptCapabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean };
  prompt_capabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean };
  sessionCapabilities?: {
    resume?: Record<string, unknown> | boolean;
    close?: Record<string, unknown> | boolean;
    load?: Record<string, unknown> | boolean;
    list?: Record<string, unknown> | boolean;
    fork?: Record<string, unknown> | boolean;
    additionalDirectories?: Record<string, unknown> | boolean;
    systemPrompt?:
      | boolean
      | { append?: boolean; override?: boolean; mode?: { append?: boolean; override?: boolean } };
  };
  session_capabilities?: AcpAgentCapabilities['sessionCapabilities'];
  mcpCapabilities?: { http?: boolean; sse?: boolean; stdio?: boolean };
  mcp_capabilities?: AcpAgentCapabilities['mcpCapabilities'];
  auth?: { logout?: Record<string, unknown> | boolean };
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

export type AcpConfigSelectOption = { value: string; name?: string; description?: string };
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
  id: HarnessId;
  name?: string;
  command: string;
  args?: readonly string[];
  cwd?: string;
  env?: Record<string, string>;
  /** `'shared'` (default) reuses one persistent ACP server; `'per-session'` spawns one per session. */
  processMode?: 'shared' | 'per-session';
  clientInfo?: { name: string; title?: string; version: string };
  initTimeoutMs?: number;
  rpcTimeoutMs?: number;
  cancelSettleMs?: number;
  closeGraceMs?: number;
  fallbackModels?: readonly AcpFallbackModel[];
  isAntigravity?: boolean;
  versionArgs?: readonly string[];
  probeModels?: (ctx: {
    binaryPath: string;
    env: Record<string, string | undefined>;
    authSummary?: string;
  }) => Promise<ModelInfo[] | undefined>;
  complianceNote?: string;
  hostMachineId?: string;
  evaluateGuard?: (payload: {
    toolName: string;
    input?: unknown;
    cwd: string;
    extraDenyPaths?: readonly string[];
  }) => GuardEvaluation;
  spawnClient?: (
    command: string,
    args: readonly string[],
    options: AcpRpcSpawnOptions,
  ) => AcpRpcClient;
  stdioMcpBridge?: {
    command: string;
    args: readonly string[];
    urlEnvVar?: string;
    tokenEnvVar?: string;
  };
};

export type AntigravityDriverOptions = Pick<
  AcpDriverConfig,
  | 'args'
  | 'cwd'
  | 'env'
  | 'processMode'
  | 'initTimeoutMs'
  | 'rpcTimeoutMs'
  | 'cancelSettleMs'
  | 'closeGraceMs'
  | 'hostMachineId'
  | 'evaluateGuard'
  | 'probeModels'
  | 'spawnClient'
> & {
  binaryPath?: string;
  sandbox?: boolean;
  addDirs?: readonly string[];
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

type AcpModeInfo = { id: string; name?: string; description?: string };
type AcpSessionOpenResponse = {
  sessionId?: string;
  configOptions?: AcpConfigOption[];
  modes?: { currentModeId?: string; availableModes?: AcpModeInfo[] };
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
  | { name: string; command: string; args: string[]; env: Array<{ name: string; value: string }> };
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
type SettledPromptOutcome = { ok: boolean; value?: AcpPromptResponse; error?: unknown };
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
type AcpModelMeta = {
  harness: HarnessId;
  harnessName: string;
  supportsImages: boolean;
  knownContextWindows?: ReadonlyMap<string, number>;
};
type AcpPermissionOption = { optionId: string; name: string; kind: string };
type AcpPermissionOutcome = {
  outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' };
};

function isMethodNotFoundError(err: unknown): boolean {
  return err instanceof AcpRpcError && err.code === -32601;
}

function findConfigOption(
  options: readonly AcpConfigOption[],
  categoryOrId: string,
): AcpConfigOption | undefined {
  return (
    options.find((o) => o.category === categoryOrId) ?? options.find((o) => o.id === categoryOrId)
  );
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

  return {
    mcpHttp: Boolean(mcpCaps?.http),
    promptImage: promptCaps?.image !== undefined ? Boolean(promptCaps.image) : isAntigravity,
    sessionResume: Boolean(sessionCaps?.resume),
    sessionClose: Boolean(sessionCaps?.close),
    additionalDirectories: Boolean(sessionCaps?.additionalDirectories),
    sessionSystemPromptAppend:
      sysPromptCap === true ||
      (isRecord(sysPromptCap) &&
        (sysPromptCap.append === true ||
          (isRecord(sysPromptCap.mode) && sysPromptCap.mode.append === true) ||
          (sysPromptCap.append === undefined && sysPromptCap.mode === undefined))),
    antigravitySystemPromptAppend: Boolean(agyMeta?.systemPrompt?.append),
    antigravityTurnUsage: Boolean(agyMeta?.turnUsage),
  };
}

function flattenConfigOptions(options: AcpConfigOption['options']): AcpConfigSelectOption[] {
  if (!Array.isArray(options)) return [];
  const flat: AcpConfigSelectOption[] = [];
  const pushOption = (entry: unknown) => {
    if (isRecord(entry) && typeof entry.value === 'string') {
      flat.push({
        value: entry.value,
        name: asNonEmptyString(entry.name),
        description: asNonEmptyString(entry.description),
      });
    }
  };
  for (const item of options) {
    if (!isRecord(item)) continue;
    const rec: Record<string, unknown> = item;
    if (Array.isArray(rec.options)) rec.options.forEach(pushOption);
    else pushOption(rec);
  }
  return flat;
}

function toAcpModelInfo(
  id: string,
  name: string | undefined,
  meta: AcpModelMeta,
  overrides?: { supportsImages?: boolean; contextWindow?: number },
): ModelInfo {
  const inferredWindow = id.toLowerCase().includes('gemini') ? 1_000_000 : DEFAULT_CONTEXT_WINDOW;
  return {
    provider: harnessProviderId(meta.harness),
    id,
    name: name || id,
    harness: meta.harness,
    harnessName: meta.harnessName,
    supportsImages: overrides?.supportsImages ?? meta.supportsImages,
    contextWindow: meta.knownContextWindows?.get(id) ?? overrides?.contextWindow ?? inferredWindow,
  };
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

/**
 * Parses `agy models` stdout into canonical `ModelInfo[]` matching ACP base
 * family IDs: strips ANSI/spinner frames, skips headers, collapses effort
 * suffixes (`-low`/`-medium`/`-high`/`-xhigh`/...) into base family IDs, and
 * deduplicates in first-seen order.
 */
export function parseAntigravityModelsOutput(
  stdout: string,
  meta?: Partial<AcpModelMeta>,
): ModelInfo[] {
  if (!stdout) return [];
  const harness = meta?.harness ?? 'antigravity';
  const modelMeta: AcpModelMeta = {
    harness,
    harnessName: meta?.harnessName ?? harnessDisplayName(harness),
    supportsImages: meta?.supportsImages ?? true,
    knownContextWindows: meta?.knownContextWindows,
  };

  type RawRow = {
    rawId: string;
    rawName: string;
    baseCandidate?: string;
    hasEffortNameSuffix: boolean;
  };
  const rows: RawRow[] = [];
  const allRawIds = new Set<string>();
  const effortSuffixesByBase = new Map<string, Set<string>>();

  for (const rawLine of stdout.replace(/\r+\n/g, '\n').replace(/\r+$/, '').split('\n')) {
    const clean = rawLine.replace(ANSI_ESCAPE_RE, '');
    const trimmed = (clean.includes('\r') ? (clean.split('\r').pop() ?? '') : clean).trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/\t+|\s{2,}/);
    if (cols.length < 2) continue;

    const rawId = cols[0].trim();
    const rawName = cols.slice(1).join(' ').trim();
    if (!rawId || !rawName || !AGY_MODEL_ID_RE.test(rawId)) continue;
    if (AGY_HEADER_ID_SET.has(rawId.toLowerCase()) && AGY_HEADER_NAME_RE.test(rawName)) continue;

    const idMatch = rawId.match(AGY_EFFORT_ID_SUFFIX_RE);
    const baseCandidate = idMatch?.[1];
    const effortSuffix = idMatch?.[2]?.toLowerCase();
    allRawIds.add(rawId);
    if (baseCandidate && effortSuffix) {
      let suffixes = effortSuffixesByBase.get(baseCandidate);
      if (!suffixes) effortSuffixesByBase.set(baseCandidate, (suffixes = new Set()));
      suffixes.add(effortSuffix);
    }
    rows.push({
      rawId,
      rawName,
      baseCandidate,
      hasEffortNameSuffix: AGY_EFFORT_NAME_SUFFIX_RE.test(rawName),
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
    const name =
      shouldCollapse && row.hasEffortNameSuffix
        ? row.rawName.replace(AGY_EFFORT_NAME_SUFFIX_RE, '').trim()
        : row.rawName;
    out.push(toAcpModelInfo(id, name, modelMeta));
  }
  return out;
}

export async function probeAntigravityCliModels(
  options: ProbeAntigravityCliModelsOptions,
): Promise<ModelInfo[] | undefined> {
  if (!options.binaryPath) return undefined;
  return spawnWithGracefulKill<ModelInfo[]>({
    command: options.binaryPath,
    args: ['models'],
    env: scrubHarnessEnv(process.env, options.env),
    timeoutMs: options.timeoutMs ?? ANTIGRAVITY_MODEL_PROBE_TIMEOUT_MS,
    killGraceMs: options.killGraceMs ?? ANTIGRAVITY_MODEL_PROBE_KILL_GRACE_MS,
    maxStdoutBytes: ANTIGRAVITY_MODEL_PROBE_MAX_BUFFER,
    stdinData: '',
    onComplete: (stdout) => {
      const parsed = parseAntigravityModelsOutput(stdout, options);
      return parsed.length > 0 ? parsed : undefined;
    },
  });
}

export function parseAcpModelsFromConfigOptions(
  configOptions: readonly AcpConfigOption[] | undefined,
  meta: AcpModelMeta,
): ModelInfo[] {
  const modelOption = Array.isArray(configOptions)
    ? findConfigOption(configOptions, 'model')
    : undefined;
  return modelOption
    ? flattenConfigOptions(modelOption.options).map((c) => toAcpModelInfo(c.value, c.name, meta))
    : [];
}

function parseLegacyAvailableModels(
  models: AcpSessionOpenResponse['models'],
  meta: AcpModelMeta,
): ModelInfo[] {
  const available = models?.availableModels;
  if (!Array.isArray(available) || available.length === 0) return [];
  return available
    .filter((m) => typeof m.modelId === 'string' && m.modelId.length > 0)
    .map((m) => toAcpModelInfo(m.modelId, m.name, meta));
}

export function mapThinkingLevelToOption(
  level: ThinkingLevel,
  choices: readonly AcpConfigSelectOption[],
): string | undefined {
  if (choices.length === 0) return undefined;
  const findForLevel = (target: ThinkingLevel): string | undefined => {
    const aliases = THINKING_ALIASES[target];
    return choices.find(
      (c) =>
        aliases.includes(c.value.toLowerCase()) || aliases.includes((c.name ?? '').toLowerCase()),
    )?.value;
  };

  const direct = findForLevel(level);
  if (direct !== undefined || level === 'off') return direct;

  const idx = THINKING_ORDER.indexOf(level);
  // `minimal` steps upward (minimal -> low -> medium); higher levels step downward first.
  const searchOrder =
    level === 'minimal'
      ? THINKING_ORDER.slice(idx + 1)
      : [...THINKING_ORDER.slice(1, idx).reverse(), ...THINKING_ORDER.slice(idx + 1)];
  for (const candidate of searchOrder) {
    const hit = findForLevel(candidate);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function mapPermissionModeToAcpMode(
  mode: PermissionMode,
  availableIds: readonly string[],
): string | undefined {
  const preferred = PERMISSION_MODE_CANDIDATES[mode] ?? PERMISSION_MODE_CANDIDATES.ask;
  if (availableIds.length === 0) return preferred[0];
  const byLower = new Map(availableIds.map((id) => [id.toLowerCase(), id]));
  for (const cand of preferred) {
    const matched = byLower.get(cand.toLowerCase());
    if (matched) return matched;
  }
  return undefined;
}

export function detectAntigravityExecutorError(text: string): string | undefined {
  if (!text) return undefined;
  for (const pattern of ANTIGRAVITY_EXECUTOR_ERROR_PATTERNS) {
    if (pattern.test(text)) {
      return (
        text
          .split('\n')
          .map((l) => l.trim())
          .find((line) => pattern.test(line)) || text.trim()
      );
    }
  }
  return undefined;
}

function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(extractTextContent).join('');
  if (!isRecord(content)) return '';
  if (content.type === 'content' && content.content !== undefined) {
    return extractTextContent(content.content);
  }
  return typeof content.text === 'string' ? content.text : '';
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
  const splitLines = (text: string | null | undefined) => {
    const arr = text ? text.replace(/\r\n/g, '\n').split('\n') : [];
    if (arr.at(-1) === '') arr.pop();
    return arr;
  };
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);

  let prefix = 0;
  while (prefix < oldLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const before = oldLines.slice(Math.max(0, prefix - 3), prefix);
  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);
  const after = oldLines.slice(oldLines.length - suffix, oldLines.length - suffix + 3);
  const start = Math.max(1, prefix - before.length + 1);
  const displayPath = filePath || 'file';

  return [
    `--- a/${displayPath}`,
    `+++ b/${displayPath}`,
    `@@ -${start},${before.length + removed.length + after.length} +${start},${before.length + added.length + after.length} @@`,
    ...before.map((l) => ` ${l}`),
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
    ...after.map((l) => ` ${l}`),
  ].join('\n');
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
    } else if (typeof item.oldText === 'string' || typeof item.newText === 'string') {
      diffs.push({
        path: filePath,
        unifiedDiff: formatUnifiedDiff(
          filePath,
          typeof item.oldText === 'string' ? item.oldText : undefined,
          typeof item.newText === 'string' ? item.newText : undefined,
        ),
      });
    }
  }
  return diffs;
}

function extractToolContentOutput(content: unknown): unknown {
  if (!Array.isArray(content) || content.length === 0) return undefined;
  const texts = content
    .filter((item): item is Record<string, unknown> => isRecord(item) && item.type !== 'diff')
    .map(extractTextContent)
    .filter(Boolean);
  return texts.length > 0 ? texts.join('\n') : undefined;
}

function extractUsageObject(raw: unknown): DriverUsage | undefined {
  if (!isRecord(raw)) return undefined;
  const inputTokens = asFiniteNumber(raw.inputTokens ?? raw.input_tokens);
  const outputTokens = asFiniteNumber(raw.outputTokens ?? raw.output_tokens);
  const totalTokens = asFiniteNumber(raw.totalTokens ?? raw.total_tokens);
  const costUsd = asFiniteNumber(raw.costUsd ?? raw.cost_usd);
  if ([inputTokens, outputTokens, totalTokens, costUsd].every((v) => v === undefined)) {
    return undefined;
  }
  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    ...defined({
      cacheReadTokens: asFiniteNumber(
        raw.cachedReadTokens ?? raw.cacheReadTokens ?? raw.cache_read_tokens,
      ),
      cacheWriteTokens: asFiniteNumber(
        raw.cachedWriteTokens ?? raw.cacheWriteTokens ?? raw.cache_write_tokens,
      ),
      thinkingTokens: asFiniteNumber(
        raw.thoughtTokens ?? raw.thinkingTokens ?? raw.thinking_tokens,
      ),
      totalTokens,
      costUsd,
    }),
  };
}

const extractAntigravityTurnUsage = (meta: unknown): DriverUsage | undefined =>
  isRecord(meta) && isRecord(meta.antigravity)
    ? extractUsageObject(meta.antigravity.turnUsage)
    : undefined;

const extractPromptUsage = (response: AcpPromptResponse): DriverUsage | undefined =>
  extractUsageObject(response.usage) ?? extractAntigravityTurnUsage(response._meta);

function mergeUsage(base: DriverUsage | undefined, incoming: DriverUsage): DriverUsage {
  if (!base) return { ...incoming };
  return {
    ...base,
    ...defined(incoming),
    inputTokens: incoming.inputTokens || base.inputTokens,
    outputTokens: incoming.outputTokens || base.outputTokens,
  };
}

function mapPermissionKind(acpKind: string | undefined): DriverApprovalRequest['kind'] {
  if (acpKind === 'execute') return 'command';
  if (acpKind === 'edit' || acpKind === 'delete' || acpKind === 'move') return 'file_change';
  return 'tool';
}

function extractSchemaOptions(
  field: Record<string, unknown>,
): Array<{ label: string; description?: string }> | undefined {
  if (Array.isArray(field.oneOf)) {
    const out: Array<{ label: string; description?: string }> = [];
    for (const entry of field.oneOf) {
      if (!isRecord(entry)) continue;
      const label = asNonEmptyString(entry.title ?? entry.const);
      if (label) out.push({ label, description: asNonEmptyString(entry.description) });
    }
    return out;
  }
  if (Array.isArray(field.enum)) {
    const enumNames = Array.isArray(field.enumNames) ? field.enumNames : [];
    return field.enum.map((val, idx) => ({
      label: asNonEmptyString(enumNames[idx]) ?? String(val),
    }));
  }
  return undefined;
}

function parseElicitationQuestions(
  params: Record<string, unknown>,
): DriverApprovalRequest['questions'] {
  if (Array.isArray(params.questions)) {
    const parsed = normalizeApprovalQuestions(params.questions, {
      idPrefix: 'q',
      oneBasedIndex: true,
      allowStringOptions: true,
    });
    if (parsed.length > 0) return parsed;
  }

  const props =
    isRecord(params.requestedSchema) && isRecord(params.requestedSchema.properties)
      ? params.requestedSchema.properties
      : undefined;
  if (!props) {
    const message = asNonEmptyString(params.message ?? params.prompt);
    return message ? [{ id: 'answer', question: message, allowFreeform: true }] : undefined;
  }

  const questions: NonNullable<DriverApprovalRequest['questions']> = [];
  for (const [key, rawField] of Object.entries(props)) {
    if (!isRecord(rawField)) continue;
    const multiSelect = rawField.type === 'array' && isRecord(rawField.items);
    const options = extractSchemaOptions(
      multiSelect ? (rawField.items as Record<string, unknown>) : rawField,
    );
    questions.push({
      id: key,
      question: asNonEmptyString(rawField.title) ?? asNonEmptyString(rawField.description) ?? key,
      ...defined({
        options: options && options.length > 0 ? options : undefined,
        multiSelect: multiSelect ? true : undefined,
      }),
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
  const props =
    isRecord(params.requestedSchema) && isRecord(params.requestedSchema.properties)
      ? params.requestedSchema.properties
      : undefined;
  if (!props) return { ...answers };

  const content: Record<string, unknown> = {};
  for (const [key, answer] of Object.entries(answers)) {
    const field = props[key];
    if (!isRecord(field) || typeof answer !== 'string') {
      content[key] = answer;
      continue;
    }
    const oneOfHit = Array.isArray(field.oneOf)
      ? field.oneOf.find((e) => isRecord(e) && (e.title === answer || String(e.const) === answer))
      : undefined;
    if (isRecord(oneOfHit) && oneOfHit.const !== undefined) {
      content[key] = oneOfHit.const;
    } else if (Array.isArray(field.enum) && Array.isArray(field.enumNames)) {
      const idx = field.enumNames.indexOf(answer);
      content[key] = idx >= 0 && idx < field.enum.length ? field.enum[idx] : answer;
    } else if (field.type === 'boolean') {
      const lower = answer.toLowerCase();
      content[key] = lower === 'true' || lower === 'yes';
    } else if (
      (field.type === 'number' || field.type === 'integer') &&
      !Number.isNaN(Number(answer))
    ) {
      content[key] = Number(answer);
    } else {
      content[key] = answer;
    }
  }
  return content;
}

type AcpSessionParams = {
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
};

class AcpSessionImpl implements AgentDriverSession {
  readonly id: string;
  readonly harness: HarnessId;
  readonly capabilities: AgentDriverCapabilities;

  private readonly cfg: AcpSessionParams;
  private configOptions: AcpConfigOption[];
  private permissionMode: PermissionMode;
  private currentModeId?: string;
  private currentModelId?: string;
  private pendingSystemPrefix?: string;
  private contextUsage?: DriverContextUsage;
  private cumulativeCostUsd = 0;
  private externalSessionRef: ExternalSessionRef;
  private activeTurn: ActiveTurnState | null = null;
  private disposed = false;

  constructor(params: AcpSessionParams) {
    this.cfg = params;
    this.id = params.sessionId;
    this.harness = params.harness;
    this.capabilities = params.capabilities;
    this.configOptions = params.configOptions;
    this.permissionMode = params.permissionMode ?? 'ask';
    this.currentModeId = params.currentModeId;
    this.currentModelId = params.currentModelId;
    this.pendingSystemPrefix = params.pendingSystemPrefix;
    this.externalSessionRef = makeExternalSessionRef(
      params.harness,
      params.sessionId,
      params.hostMachineId,
    );
  }

  getExternalSessionRef(): ExternalSessionRef {
    return this.externalSessionRef;
  }

  getContextUsage(): DriverContextUsage | undefined {
    return this.contextUsage;
  }

  private setConfigOption(configId: string, value: string) {
    return this.cfg.connection.rpc.request<{ configOptions?: AcpConfigOption[] }>(
      'session/set_config_option',
      { sessionId: this.id, configId, value },
      { timeoutMs: this.cfg.rpcTimeoutMs },
    );
  }

  async setModel(_provider: string, id: string): Promise<void> {
    if (this.disposed || !id) return;
    const modelOpt = findConfigOption(this.configOptions, 'model');
    if (modelOpt?.currentValue === id || this.currentModelId === id) return;
    try {
      const res = await this.setConfigOption(modelOpt?.id ?? 'model', id);
      this.currentModelId = id;
      if (Array.isArray(res?.configOptions)) this.applyConfigOptions(res.configOptions);
    } catch (err) {
      if (!isMethodNotFoundError(err)) throw err;
      await this.cfg.connection.rpc.request(
        'session/set_model',
        { sessionId: this.id, modelId: id },
        { timeoutMs: this.cfg.rpcTimeoutMs },
      );
      this.currentModelId = id;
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
    const res = await this.setConfigOption(thoughtOpt.id, mapped);
    if (Array.isArray(res?.configOptions)) this.applyConfigOptions(res.configOptions);
    else thoughtOpt.currentValue = mapped;
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    if (this.disposed) return;
    const modeOpt = findConfigOption(this.configOptions, 'mode');
    const availableIds =
      this.cfg.availableModes.length > 0
        ? this.cfg.availableModes.map((m) => m.id)
        : modeOpt
          ? flattenConfigOptions(modeOpt.options).map((o) => o.value)
          : [];
    const targetModeId = mapPermissionModeToAcpMode(mode, availableIds);
    if (!targetModeId || (this.currentModeId ?? modeOpt?.currentValue) === targetModeId) {
      this.permissionMode = mode;
      return;
    }

    // Fail closed immediately when leaving `'full'`, but await server confirmation before promoting.
    if (mode !== 'full' && this.permissionMode === 'full') this.permissionMode = mode;

    const syncAppliedMode = (nextConfigOptions?: AcpConfigOption[]) => {
      this.currentModeId = targetModeId;
      if (Array.isArray(nextConfigOptions)) this.applyConfigOptions(nextConfigOptions);
      else if (modeOpt) modeOpt.currentValue = targetModeId;
      this.permissionMode = mode;
    };

    const setViaConfigOption = async () => {
      const res = await this.setConfigOption((modeOpt as AcpConfigOption).id, targetModeId);
      syncAppliedMode(res?.configOptions);
    };

    if (this.cfg.availableModes.length === 0 && modeOpt) {
      try {
        await setViaConfigOption();
        return;
      } catch (err) {
        if (!isMethodNotFoundError(err)) throw err;
      }
    }

    try {
      await this.cfg.connection.rpc.request(
        'session/set_mode',
        { sessionId: this.id, modeId: targetModeId },
        { timeoutMs: this.cfg.rpcTimeoutMs },
      );
      syncAppliedMode();
    } catch (err) {
      if (!isMethodNotFoundError(err)) throw err;
      if (modeOpt) await setViaConfigOption();
      else this.permissionMode = mode;
    }
  }

  steer(text: string, images?: ChatImageInput[]): boolean {
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted || turn.settled) return false;
    void this.trackPromptCall(
      turn,
      this.cfg.connection.rpc.request<AcpPromptResponse>('session/prompt', {
        sessionId: this.id,
        prompt: this.buildPromptBlocks(text, images, false),
      }),
    );
    return true;
  }

  async runTurn(input: DriverTurnInput): Promise<DriverTurnResult> {
    if (this.disposed) return this.emptyResult('error', 'ACP session has been disposed');
    if (this.activeTurn) throw new Error(`ACP session "${this.id}" already has an active turn`);

    this.externalSessionRef = { ...this.externalSessionRef, updatedAt: Date.now() };
    input.callbacks.onSessionRef?.(this.externalSessionRef);
    if (input.signal.aborted) return this.emptyResult('aborted');

    const usedPrefix = this.pendingSystemPrefix;
    const promptBlocks = this.buildPromptBlocks(input.prompt, input.images, true);
    if (usedPrefix !== undefined) this.pendingSystemPrefix = undefined;

    let triggerAbort!: () => void;
    const abortPromise = new Promise<void>((resolve) => {
      triggerAbort = resolve;
    });
    let forceCancel!: () => void;
    const cancelPromise = new Promise<'cancel_timeout'>((resolve) => {
      forceCancel = () => resolve('cancel_timeout');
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
      forceCancel,
    };
    this.activeTurn = turn;

    let cancelTimer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (turn.settled || turn.aborted) return;
      turn.aborted = true;
      turn.triggerAbort();
      this.cfg.connection.rpc.notify('session/cancel', { sessionId: this.id });
      cancelTimer = setTimeout(
        forceCancel,
        this.cfg.cancelSettleMs,
      );
      cancelTimer.unref?.();
    };
    input.signal.addEventListener('abort', onAbort, { once: true });

    this.trackPromptCall(
      turn,
      this.cfg.connection.rpc.request<AcpPromptResponse>('session/prompt', {
        sessionId: this.id,
        prompt: promptBlocks,
      }),
    );

    try {
      const raceResult = await Promise.race([this.drainPrompts(turn), cancelPromise]);
      turn.settled = true;

      if (raceResult === 'cancel_timeout' || turn.aborted) {
        if (usedPrefix !== undefined && !turn.hasActivity) this.pendingSystemPrefix = usedPrefix;
        return this.finalizeTurnResult(turn, 'aborted');
      }
      if (raceResult.kind === 'error') {
        if (usedPrefix !== undefined && !turn.hasActivity) this.pendingSystemPrefix = usedPrefix;
        return this.finalizeTurnResult(turn, 'error', errorMessage(raceResult.error));
      }

      const response = raceResult.response;
      if (turn.usage && turn.usageUpdatedFromPrompt) turn.callbacks.onUsage?.(turn.usage);

      const rawStop = response?.stopReason;
      if (rawStop === 'cancelled') return this.finalizeTurnResult(turn, 'aborted');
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
      if (this.cfg.isAntigravity && (rawStop === undefined || rawStop === 'end_turn')) {
        const execError = detectAntigravityExecutorError(turn.finalText);
        if (execError) return this.finalizeTurnResult(turn, 'error', execError);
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
      if (this.activeTurn === turn) this.activeTurn = null;
    }
  }

  private emptyResult(
    stopReason: NonNullable<DriverTurnResult['stopReason']>,
    errorMessage?: string,
  ): DriverTurnResult {
    return buildTurnResult({
      finalText: '',
      stopReason,
      errorMessage,
      externalSession: this.externalSessionRef,
    });
  }

  private async drainPrompts(
    turn: ActiveTurnState,
  ): Promise<
    { kind: 'done'; response: AcpPromptResponse | undefined } | { kind: 'error'; error: unknown }
  > {
    let finalResponse: AcpPromptResponse | undefined;
    let lastError: unknown;
    while (turn.pendingPrompts.size > 0) {
      const batch = [...turn.pendingPrompts];
      const outcomes = await Promise.all(batch);
      for (let i = 0; i < batch.length; i++) {
        turn.pendingPrompts.delete(batch[i]);
        const outcome = outcomes[i];
        if (!outcome.ok) {
          lastError = outcome.error;
          continue;
        }
        const val = outcome.value;
        if (!val) continue;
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
    }
    return !finalResponse && lastError !== undefined
      ? { kind: 'error', error: lastError }
      : { kind: 'done', response: finalResponse };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    if (this.activeTurn && !this.activeTurn.settled) {
      this.activeTurn.aborted = true;
      this.activeTurn.settled = true;
      this.activeTurn.triggerAbort();
      this.activeTurn.forceCancel?.();
      this.cfg.connection.rpc.notify('session/cancel', { sessionId: this.id });
    }
    if (this.cfg.connection.caps.sessionClose && !this.cfg.connection.rpc.isClosed) {
      await this.cfg.connection.rpc
        .request(
          'session/close',
          { sessionId: this.id },
          { timeoutMs: DEFAULT_SESSION_CLOSE_TIMEOUT_MS },
        )
        .catch(() => {});
    }
    await this.cfg.onDisposeCleanup();
  }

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
        const modeOpt = findConfigOption(this.configOptions, 'mode');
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
    case 'tool_call':
    case 'tool_call_update':
      turn.hasActivity = true;
      this.handleToolCall(turn, update, kind === 'tool_call');
      return;
    case 'usage_update':
      this.handleUsageUpdate(turn, update);
      return;
    }
  }

  async handlePermissionRequest(
    params: Record<string, unknown>,
    rpcId: JsonRpcId,
  ): Promise<AcpPermissionOutcome> {
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted || turn.settled) {
      return { outcome: { outcome: 'cancelled' } };
    }

    const toolCall = asRecord(params.toolCall);
    const options: AcpPermissionOption[] = Array.isArray(params.options)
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

    if (this.cfg.evaluateGuard) {
      const verdict = this.cfg.evaluateGuard({
        toolName,
        input: toolInput,
        cwd: this.cfg.cwd,
        extraDenyPaths: this.cfg.hardDenyPaths,
      });
      if (verdict.decision === 'deny') return this.selectRejectionOption(options);
    }

    if (this.permissionMode === 'full') {
      const allowOption = this.selectOption(options, ['allow_once', 'allow_always'], 'allow');
      if (allowOption) return { outcome: { outcome: 'selected', optionId: allowOption.optionId } };
    }

    const decision = await this.awaitTurnApproval(turn, {
      requestId: String(rpcId),
      toolCallId: asNonEmptyString(toolCall.toolCallId ?? toolCall.id),
      toolName,
      title: asNonEmptyString(toolCall.title) ?? toolName,
      description: asNonEmptyString(toolCall.description),
      input: toolInput,
      kind: mapPermissionKind(asNonEmptyString(toolCall.kind)),
    });
    if (!decision) return { outcome: { outcome: 'cancelled' } };

    if (decision.approved) {
      const preferred = isPersistentApprovalScope(decision.scope)
        ? (['allow_always', 'allow_once'] as const)
        : (['allow_once', 'allow_always'] as const);
      const chosen = this.selectOption(options, preferred, 'allow') ?? options[0];
      return chosen
        ? { outcome: { outcome: 'selected', optionId: chosen.optionId } }
        : { outcome: { outcome: 'cancelled' } };
    }
    return this.selectRejectionOption(options);
  }

  async handleElicitationRequest(
    params: Record<string, unknown>,
    rpcId: JsonRpcId,
  ): Promise<{ action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }> {
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted || turn.settled) return { action: 'cancel' };

    const questions = parseElicitationQuestions(params);
    const decision = await this.awaitTurnApproval(turn, {
      requestId: String(rpcId),
      toolCallId: asNonEmptyString(params.toolCallId),
      toolName: 'ask_question',
      title: asNonEmptyString(params.title) ?? asNonEmptyString(params.message) ?? 'Agent question',
      description: asNonEmptyString(params.message),
      input: params,
      kind: 'question',
      ...(questions ? { questions } : {}),
    });
    if (!decision) return { action: 'cancel' };
    if (!decision.approved) return { action: 'decline' };
    return { action: 'accept', content: buildElicitationAcceptContent(params, decision) };
  }

  private async awaitTurnApproval(
    turn: ActiveTurnState,
    req: DriverApprovalRequest,
  ): Promise<DriverApprovalDecision | null> {
    const res = await Promise.race([
      turn.callbacks
        .requestApproval(req)
        .then((decision) => ({ kind: 'decision' as const, decision })),
      turn.abortPromise.then(() => ({ kind: 'aborted' as const })),
    ]);
    if (res.kind === 'aborted' || turn.aborted || turn.settled || res.decision.stopped) return null;
    return res.decision;
  }

  private selectOption(
    options: readonly AcpPermissionOption[],
    preferredKinds: readonly string[],
    fallbackPrefix: string,
  ): AcpPermissionOption | undefined {
    for (const kind of preferredKinds) {
      const match = options.find((o) => o.kind === kind);
      if (match) return match;
    }
    return options.find((o) => o.kind.startsWith(fallbackPrefix));
  }

  private selectRejectionOption(options: readonly AcpPermissionOption[]): AcpPermissionOutcome {
    const match = this.selectOption(options, ['reject_once', 'reject_always'], 'reject');
    return match
      ? { outcome: { outcome: 'selected', optionId: match.optionId } }
      : { outcome: { outcome: 'cancelled' } };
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
    } else if (
      (isInitial && name !== 'tool') ||
      (isRecord(update._meta) &&
        (asNonEmptyString(update._meta.toolName) ?? asNonEmptyString(update._meta.name))) ||
      asNonEmptyString(update.name) ||
      ((tracked.name === 'tool' || tracked.name === 'other') && asNonEmptyString(update.title))
    ) {
      tracked.name = name;
    }

    for (const diff of extractDiffsFromContent(update.content)) {
      const dedupeKey = `${diff.path ?? ''}\0${diff.unifiedDiff}`;
      if (!tracked.emittedDiffs.has(dedupeKey)) {
        tracked.emittedDiffs.add(dedupeKey);
        tracked.lastDiff = diff.unifiedDiff;
        turn.callbacks.onDiff?.(diff);
      }
    }

    const status = asNonEmptyString(update.status);
    if (
      status === 'completed' ||
      status === 'failed' ||
      status === 'error' ||
      status === 'cancelled'
    ) {
      if (!tracked.ended) {
        tracked.ended = true;
        turn.callbacks.onToolEnd({
          id,
          name: tracked.name,
          output: update.rawOutput ?? extractToolContentOutput(update.content) ?? null,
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
        turn.callbacks.onToolUpdate?.({ id, name: tracked.name, partialResult });
      }
    }
  }

  private handleUsageUpdate(turn: ActiveTurnState, update: Record<string, unknown>): void {
    const used = asFiniteNumber(update.used);
    const size = asFiniteNumber(update.size);
    if (used !== undefined && size !== undefined && size > 0) {
      const percent = Math.min(100, Math.round((used / size) * 1000) / 10);
      this.contextUsage = { tokens: used, contextWindow: size, percent };
      this.cfg.onContextWindowLearned(this.currentModelId, size);
      turn.callbacks.onContextUsage?.(this.contextUsage);
    }

    let deltaCostUsd: number | undefined;
    if (isRecord(update.cost)) {
      const amount = asFiniteNumber(update.cost.amount);
      const currency = asNonEmptyString(update.cost.currency);
      if (amount !== undefined && (!currency || currency.toUpperCase() === 'USD')) {
        if (amount >= this.cumulativeCostUsd) this.cumulativeCostUsd = amount;
        deltaCostUsd = Math.max(0, this.cumulativeCostUsd - turn.turnCostBaselineUsd);
      }
    }

    const tokenUsage = extractUsageObject(update) ?? extractAntigravityTurnUsage(update._meta);
    if (tokenUsage || deltaCostUsd !== undefined) {
      turn.usage = mergeUsage(turn.usage, {
        inputTokens: tokenUsage?.inputTokens ?? turn.usage?.inputTokens ?? 0,
        outputTokens: tokenUsage?.outputTokens ?? turn.usage?.outputTokens ?? 0,
        ...defined({
          cacheReadTokens: tokenUsage?.cacheReadTokens,
          cacheWriteTokens: tokenUsage?.cacheWriteTokens,
          thinkingTokens: tokenUsage?.thinkingTokens,
          totalTokens: tokenUsage?.totalTokens,
          costUsd: deltaCostUsd,
        }),
      });
      turn.callbacks.onUsage?.(turn.usage);
    }
  }

  private applyConfigOptions(options: AcpConfigOption[]): void {
    this.configOptions = options;
    const modelOpt = findConfigOption(options, 'model');
    if (modelOpt?.currentValue) this.currentModelId = modelOpt.currentValue;
    const modeOpt = findConfigOption(options, 'mode');
    if (modeOpt?.currentValue) this.currentModeId = modeOpt.currentValue;
    this.cfg.onConfigOptionsObserved(options);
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
    if (images?.length && this.cfg.connection.caps.promptImage) {
      for (const img of images)
        blocks.push({ type: 'image', data: img.data, mimeType: img.mimeType });
    }
    return blocks;
  }

  private trackPromptCall(
    turn: ActiveTurnState,
    promise: Promise<AcpPromptResponse>,
  ): Promise<SettledPromptOutcome> {
    const wrapped = promise.then(
      (value): SettledPromptOutcome => ({ ok: true, value }),
      (error): SettledPromptOutcome => ({ ok: false, error }),
    );
    turn.pendingPrompts.add(wrapped);
    return wrapped;
  }

  private finalizeTurnResult(
    turn: ActiveTurnState,
    stopReason: NonNullable<DriverTurnResult['stopReason']>,
    errMsg?: string,
  ): DriverTurnResult {
    return buildTurnResult({
      finalText: turn.finalText,
      finalThinking: turn.finalThinking,
      usage: turn.usage,
      stopReason,
      errorMessage: errMsg,
      externalSession: this.externalSessionRef,
    });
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
    ...STANDARD_DRIVER_CAPABILITIES,
    compact: false,
  };

  let sharedConnectionPromise: Promise<AcpConnection> | null = null;
  const dedicatedConnections = new Set<AcpConnection>();
  const inFlightDedicatedSpawns = new Set<Promise<AcpConnection>>();
  let driverDisposed = false;
  let lastInitResult: AcpInitializeResult | undefined;
  const knownContextWindows = new Map<string, number>();
  const modelCache = new ModelProbeCache();

  const effectiveSupportsImages = () =>
    lastInitResult !== undefined
      ? normalizeCapabilities(lastInitResult, isAntigravity).promptImage
      : isAntigravity;

  const modelMeta = (supportsImages: boolean): AcpModelMeta => ({
    harness: config.id,
    harnessName: displayName,
    supportsImages,
    knownContextWindows,
  });

  const updateModelsFromConfigOptions = (
    options: readonly AcpConfigOption[] | undefined,
    supportsImages: boolean,
    allowCacheSync = true,
  ) => {
    const parsed = parseAcpModelsFromConfigOptions(options, modelMeta(supportsImages));
    if (parsed.length > 0) modelCache.recordSessionDiscovery(parsed, { allowCacheSync });
  };

  const updateLearnedContextWindow = (modelId: string | undefined, contextWindow: number) => {
    if (!modelId || contextWindow <= 0) return;
    knownContextWindows.set(modelId, contextWindow);
    const current = modelCache.getModels();
    if (current) {
      modelCache.recordSessionDiscovery(
        current.map((m) => (m.id === modelId ? { ...m, contextWindow } : m)),
      );
    }
  };

  const spawnAndInitialize = async (
    envOverrides?: Record<string, string>,
    cwdOverride?: string,
  ): Promise<AcpConnection> => {
    const rpc = (config.spawnClient ?? AcpRpcClient.spawn)(config.command, config.args ?? [], {
      cwd: cwdOverride ?? config.cwd,
      env: scrubHarnessEnv(process.env, { ...config.env, ...envOverrides }),
      closeGraceMs: config.closeGraceMs,
    });
    const sessions = new Map<string, AcpSessionImpl>();

    rpc.onNotification((method, params) => {
      if (method !== 'session/update' || !isRecord(params)) return;
      const sid = asNonEmptyString(params.sessionId);
      if (sid && isRecord(params.update)) sessions.get(sid)?.handleSessionUpdate(params.update);
    });

    rpc.onRequest(async (method, params, id) => {
      const rec = asRecord(params);
      const sid = asNonEmptyString(rec.sessionId);
      const sess = sid ? sessions.get(sid) : undefined;
      if (method === 'session/request_permission') {
        return sess ? sess.handlePermissionRequest(rec, id) : { outcome: { outcome: 'cancelled' } };
      }
      if (ELICITATION_METHODS.has(method)) {
        return sess ? sess.handleElicitationRequest(rec, id) : { action: 'cancel' };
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
    const conn: AcpConnection = {
      rpc,
      initResult,
      caps: normalizeCapabilities(initResult, isAntigravity),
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
    if (processMode === 'per-session' || (opts.env && Object.keys(opts.env).length > 0)) {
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
            if (sharedConnectionPromise === created) sharedConnectionPromise = null;
          });
          return conn;
        },
        (err) => {
          if (sharedConnectionPromise === created) sharedConnectionPromise = null;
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
    const params: Record<string, unknown> = {
      cwd: opts.cwd,
      mcpServers: buildMcpServers(opts, caps),
    };
    if (opts.additionalDirs?.length && caps.additionalDirectories) {
      params.additionalDirectories = [...opts.additionalDirs];
    }

    const antigravityMeta: Record<string, unknown> = {};
    if (isAntigravity && opts.mcpEndpoint)
      antigravityMeta.eagerMcpServers = [opts.mcpEndpoint.name];

    const combinedSystemPrompt = combineSystemPrompt(
      opts.systemPromptAppend,
      includeHandoff ? opts.handoff?.summaryText : undefined,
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
    if (Object.keys(antigravityMeta).length > 0) params._meta = { antigravity: antigravityMeta };
    return { params, fallbackPrefix };
  };

  const listModels = async (): Promise<ModelInfo[]> => {
    const discovered = modelCache.getModels();
    if (discovered && discovered.length > 0) return discovered;
    const source = config.fallbackModels ?? (isAntigravity ? ANTIGRAVITY_FALLBACK_MODELS : []);
    const meta = modelMeta(effectiveSupportsImages());
    return source.map((m) =>
      toAcpModelInfo(m.id, m.name, meta, {
        supportsImages: m.supportsImages,
        contextWindow: m.contextWindow,
      }),
    );
  };

  const probe = async (opts?: DriverProbeOptions): Promise<HarnessStatus> => {
    const binaryPath = await resolveExecutablePath(config.command, config.env);
    if (!binaryPath) return notInstalledStatus(config.id, displayName, config.complianceNote);

    const mergedEnv: Record<string, string | undefined> = { ...process.env, ...config.env };
    const version =
      asNonEmptyString(lastInitResult?.agentInfo?.version) ??
      (await probeCliVersion(binaryPath, {
        args: config.versionArgs ?? ['--version'],
        timeoutMs: 5_000,
        env: mergedEnv,
        parse: (stdout) => stdout.trim().split('\n')[0]?.trim() || undefined,
      }));

    let authState: HarnessAuthState = 'ready';
    let authSummary: string | undefined;
    const binName = path.basename(binaryPath).toLowerCase();
    const isAgyBinary = binName === 'agy' || binName === 'agy.exe';

    if (isAntigravity) {
      const firstStatusLine = (out: unknown, errOut: unknown) =>
        `${typeof out === 'string' ? out : ''}\n${typeof errOut === 'string' ? errOut : ''}`
          .trim()
          .split('\n')[0]
          ?.trim() || undefined;
      if (mergedEnv.GEMINI_API_KEY) authSummary = 'Gemini API key';
      else if (mergedEnv.AGY_ADC_AUTH === 'true' || mergedEnv.AGY_ADC_AUTH === '1')
        authSummary = 'Vertex ADC';
      else if (isAgyBinary) {
        try {
          const { stdout, stderr } = await execWithTimeout(binaryPath, ['login', '--status'], {
            timeoutMs: 3_000,
            env: mergedEnv,
          });
          if (/not\s+(signed|logged)\s+in|unauthenticated/i.test(`${stdout}\n${stderr}`)) {
            authState = 'unauthenticated';
          }
          authSummary = firstStatusLine(stdout, stderr);
        } catch (err) {
          authState = 'unauthenticated';
          if (isRecord(err)) authSummary = firstStatusLine(err.stdout, err.stderr);
        }
      }
    }

    if (authState === 'ready' && (config.probeModels || (isAntigravity && isAgyBinary))) {
      const supportsImages = effectiveSupportsImages();
      await modelCache.resolve({
        binaryPath,
        authSummary,
        force: opts?.force === true,
        fetcher: () =>
          config.probeModels
            ? config.probeModels({ binaryPath, env: mergedEnv, authSummary })
            : probeAntigravityCliModels({
              binaryPath,
              env: config.env,
              harness: config.id,
              harnessName: displayName,
              supportsImages,
              knownContextWindows,
            }),
      });
    }

    return buildHarnessStatus({
      id: config.id,
      name: displayName,
      installed: true,
      binaryPath,
      version,
      authState,
      authSummary,
      complianceNote: config.complianceNote,
      models: authState === 'ready' ? await listModels() : [],
    });
  };

  const createSession = async (opts: DriverSessionOptions): Promise<AgentDriverSession> => {
    const { connection, dedicated } = await getConnection(opts);
    const { rpc, caps } = connection;

    const openFresh = async () => {
      const built = buildOpenParams(opts, caps, true);
      const response = await rpc.request<AcpSessionOpenResponse>('session/new', built.params, {
        timeoutMs: rpcTimeoutMs,
      });
      return {
        openResponse: response,
        nativeSessionId: asNonEmptyString(response?.sessionId),
        fallbackPrefix: built.fallbackPrefix,
      };
    };

    let opened: {
      openResponse: AcpSessionOpenResponse;
      nativeSessionId?: string;
      fallbackPrefix?: string;
    };
    try {
      if (opts.resumeRef?.harness === config.id && opts.resumeRef.sessionId && caps.sessionResume) {
        const resumeBuilt = buildOpenParams(opts, caps, false);
        try {
          const response = await rpc.request<AcpSessionOpenResponse>(
            'session/resume',
            { sessionId: opts.resumeRef.sessionId, ...resumeBuilt.params },
            { timeoutMs: rpcTimeoutMs },
          );
          opened = {
            openResponse: response,
            nativeSessionId: asNonEmptyString(response?.sessionId) ?? opts.resumeRef.sessionId,
            fallbackPrefix: resumeBuilt.fallbackPrefix,
          };
        } catch {
          opened = await openFresh();
        }
      } else {
        opened = await openFresh();
      }
      if (!opened.nativeSessionId) {
        throw new AcpRpcError('ACP server returned session response without sessionId', -32603);
      }
    } catch (err) {
      if (dedicated) await connection.dispose();
      throw err;
    }

    const { openResponse, nativeSessionId, fallbackPrefix } = opened;
    const configOptions = Array.isArray(openResponse.configOptions)
      ? openResponse.configOptions
      : [];
    const availableModes = Array.isArray(openResponse.modes?.availableModes)
      ? openResponse.modes.availableModes
      : [];
    const allowCacheSync = !hasEnvKeyMatch(opts.env, ANTIGRAVITY_AUTH_ENV_KEYS);

    updateModelsFromConfigOptions(configOptions, caps.promptImage, allowCacheSync);
    if (!modelCache.getModels()?.length) {
      const legacy = parseLegacyAvailableModels(openResponse.models, modelMeta(caps.promptImage));
      if (legacy.length > 0) modelCache.recordSessionDiscovery(legacy, { allowCacheSync });
    }

    const session = new AcpSessionImpl({
      sessionId: nativeSessionId,
      harness: config.id,
      capabilities: { ...baseCapabilities, images: caps.promptImage },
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
      currentModeId:
        asNonEmptyString(openResponse.modes?.currentModeId) ??
        findConfigOption(configOptions, 'mode')?.currentValue,
      currentModelId:
        findConfigOption(configOptions, 'model')?.currentValue ??
        asNonEmptyString(openResponse.models?.currentModelId),
      pendingSystemPrefix: fallbackPrefix,
      onConfigOptionsObserved: (nextOptions) =>
        updateModelsFromConfigOptions(nextOptions, caps.promptImage, allowCacheSync),
      onContextWindowLearned: updateLearnedContextWindow,
      onDisposeCleanup: async () => {
        connection.sessions.delete(nativeSessionId);
        if (dedicated) await connection.dispose();
      },
    });
    connection.sessions.set(nativeSessionId, session);

    try {
      if (opts.model?.id) {
        try {
          await session.setModel(opts.model.provider, opts.model.id);
        } catch (modelErr) {
          // A fallback model cached before server configOptions arrived may not exist; stay on default.
          if (modelCache.getModels()?.some((m) => m.id === opts.model?.id)) throw modelErr;
        }
      }
      if (opts.thinkingLevel) await session.setThinkingLevel(opts.thinkingLevel);
      if (opts.permissionMode) await session.setPermissionMode(opts.permissionMode);
    } catch (err) {
      await session.dispose();
      throw err;
    }

    return session;
  };

  const disposeConnection = async (conn: AcpConnection) => {
    await Promise.allSettled([...conn.sessions.values()].map((s) => s.dispose()));
    await conn.dispose();
  };

  const dispose = async () => {
    driverDisposed = true;
    const shared = sharedConnectionPromise;
    sharedConnectionPromise = null;
    await Promise.all([
      ...[...inFlightDedicatedSpawns].map((p) => p.then((c) => c.dispose()).catch(() => {})),
      ...(shared ? [shared.then(disposeConnection).catch(() => {})] : []),
      ...[...dedicatedConnections].map((c) => disposeConnection(c).catch(() => {})),
    ]);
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
  const { binaryPath, sandbox, addDirs, args, processMode, ...rest } = opts;
  return createAcpDriver({
    ...rest,
    id: 'antigravity',
    name: harnessDisplayName('antigravity'),
    command: binaryPath ?? 'agy',
    args: args
      ? [...args]
      : [
        'acp',
        '--process-per-session',
        ...(sandbox ? ['--sandbox'] : []),
        ...(addDirs ?? []).flatMap((dir) => ['--add-dir', dir]),
      ],
    processMode: processMode ?? 'shared',
    isAntigravity: true,
    fallbackModels: ANTIGRAVITY_FALLBACK_MODELS,
  });
}

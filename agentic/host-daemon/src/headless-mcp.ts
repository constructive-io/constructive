// Headless-safe Constructive MCP tools and lazy per-chat loopback server registry
// for external native CLI harnesses (Antigravity ACP, Claude Agent SDK, Codex, ACP).
//
// Zero Electron imports. Provides `create_plan`, `update_plan_step`, `clear_plan`,
// and `run_preflight` over isolated per-chat bearer-authenticated loopback MCP URLs.

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  type LoopbackMcpEndpoint,
  LoopbackMcpServer,
  type LoopbackMcpServerOptions,
  type LoopbackMcpTool,
  type LoopbackMcpToolResult,
} from './drivers/index.js';
import { resolveJailedPath } from './workspace-ops.js';

const execFileAsync = promisify(execFile);

const PREFLIGHT_TIMEOUT_MS = 3_000;
const PREFLIGHT_BINARIES = ['git', 'node', 'pnpm'] as const;

export type HeadlessPlanStepStatus = 'pending' | 'in_progress' | 'done';

export interface HeadlessPlanStep {
  label: string;
  status: HeadlessPlanStepStatus;
}

export type HeadlessPlanEvent =
  | {
      kind: 'created';
      chatId?: string;
      steps: HeadlessPlanStep[];
    }
  | {
      kind: 'step_updated';
      chatId?: string;
      step: number;
      status: HeadlessPlanStepStatus;
      label?: string;
      total: number;
      steps: HeadlessPlanStep[];
    }
  | {
      kind: 'cleared';
      chatId?: string;
    };

export type HeadlessPlanEventHandler = (event: HeadlessPlanEvent) => void;

export type PreflightBinary = (typeof PREFLIGHT_BINARIES)[number];

export interface PreflightBinaryStatus {
  available: boolean;
  version?: string;
}

export interface HeadlessPreflightResult {
  ok: boolean;
  cwd: string;
  cwdExists: boolean;
  cwdIsDirectory: boolean;
  isGitRepo: boolean;
  gitBranch?: string;
  gitDirty?: boolean;
  binaries: Record<PreflightBinary, PreflightBinaryStatus>;
  missing: PreflightBinary[];
  platform: string;
  arch: string;
  nodeVersion: string;
}

export type PreflightBinaryChecker = (
  binary: PreflightBinary,
  cwd: string,
  signal?: AbortSignal,
) => Promise<PreflightBinaryStatus>;

export interface CreateHeadlessMcpToolsOptions {
  cwd: string;
  chatId?: string;
  onPlanEvent?: HeadlessPlanEventHandler;
  /** Optional binary probe override for deterministic tests. */
  checkBinary?: PreflightBinaryChecker;
}

const VALID_PLAN_STATUSES = new Set<string>(['pending', 'in_progress', 'done']);

const CREATE_PLAN_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
      minItems: 1,
      description: 'Ordered list of steps for the current run.',
    },
  },
  required: ['steps'],
  additionalProperties: false,
};

const UPDATE_PLAN_STEP_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    step: {
      type: 'integer',
      minimum: 1,
      description: '1-based step number from create_plan.',
    },
    status: {
      type: 'string',
      enum: ['pending', 'in_progress', 'done'],
      description: 'New status for the step.',
    },
  },
  required: ['step', 'status'],
  additionalProperties: false,
};

const CLEAR_PLAN_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

const RUN_PREFLIGHT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    cwd: {
      type: 'string',
      description:
        'Optional relative subdirectory within the workspace to inspect (defaults to the workspace root).',
    },
  },
  additionalProperties: false,
};

function errorResult(message: string): LoopbackMcpToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

async function defaultCheckBinary(
  binary: PreflightBinary,
  cwd: string,
  signal?: AbortSignal,
): Promise<PreflightBinaryStatus> {
  try {
    const { stdout } = await execFileAsync(binary, ['--version'], {
      cwd,
      timeout: PREFLIGHT_TIMEOUT_MS,
      encoding: 'utf8',
      signal,
    });
    const version = stdout.trim().split(/\r?\n/, 1)[0]?.trim();
    return version ? { available: true, version } : { available: false };
  } catch {
    return { available: false };
  }
}

async function probeGitRepo(
  cwd: string,
  signal?: AbortSignal,
): Promise<{ isGitRepo: boolean; gitBranch?: string; gitDirty?: boolean }> {
  try {
    const { stdout: inside } = await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd,
      timeout: PREFLIGHT_TIMEOUT_MS,
      encoding: 'utf8',
      signal,
    });
    if (inside.trim() !== 'true') {
      return { isGitRepo: false };
    }
  } catch {
    return { isGitRepo: false };
  }

  let gitBranch: string | undefined;
  let gitDirty: boolean | undefined;

  try {
    const { stdout: branchOut } = await execFileAsync(
      'git',
      ['rev-parse', '--abbrev-ref', 'HEAD'],
      {
        cwd,
        timeout: PREFLIGHT_TIMEOUT_MS,
        encoding: 'utf8',
        signal,
      },
    );
    const trimmed = branchOut.trim();
    if (trimmed) gitBranch = trimmed;
  } catch {
    // Unborn HEAD or detached state without commits; leave branch undefined.
  }

  try {
    const { stdout: statusOut } = await execFileAsync('git', ['status', '--porcelain'], {
      cwd,
      timeout: PREFLIGHT_TIMEOUT_MS,
      encoding: 'utf8',
      signal,
    });
    gitDirty = statusOut.trim().length > 0;
  } catch {
    // Best-effort dirty check.
  }

  return {
    isGitRepo: true,
    ...(gitBranch !== undefined ? { gitBranch } : {}),
    ...(gitDirty !== undefined ? { gitDirty } : {}),
  };
}

/**
 * Inspect headless workspace readiness (`cwd`, git repo state, and `git`/`node`/`pnpm` binaries)
 * cleanly without any Electron or UI dependencies.
 */
export async function runHeadlessPreflight(
  cwd: string,
  opts: {
    checkBinary?: PreflightBinaryChecker;
    signal?: AbortSignal;
  } = {},
): Promise<HeadlessPreflightResult> {
  const resolvedCwd = path.resolve(cwd);
  let cwdExists = false;
  let cwdIsDirectory = false;

  try {
    const stat = await fs.stat(resolvedCwd);
    cwdExists = true;
    cwdIsDirectory = stat.isDirectory();
  } catch {
    cwdExists = false;
    cwdIsDirectory = false;
  }

  const probeDir = cwdIsDirectory ? resolvedCwd : process.cwd();
  const check = opts.checkBinary ?? defaultCheckBinary;

  const [git, node, pnpm] = await Promise.all(
    PREFLIGHT_BINARIES.map((bin) =>
      check(bin, probeDir, opts.signal).catch((): PreflightBinaryStatus => ({ available: false })),
    ),
  );

  const binaries: Record<PreflightBinary, PreflightBinaryStatus> = { git, node, pnpm };
  const missing = PREFLIGHT_BINARIES.filter((bin) => !binaries[bin].available);

  const gitInfo =
    cwdIsDirectory && binaries.git.available
      ? await probeGitRepo(resolvedCwd, opts.signal)
      : { isGitRepo: false };

  return {
    ok: cwdExists && cwdIsDirectory && missing.length === 0,
    cwd: resolvedCwd,
    cwdExists,
    cwdIsDirectory,
    ...gitInfo,
    binaries,
    missing,
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
  };
}

function formatPreflightSummary(res: HeadlessPreflightResult): string {
  const lines: string[] = [
    `Preflight: ${res.ok ? 'OK' : 'ISSUES DETECTED'}`,
    `Workspace: ${res.cwd} (${res.cwdExists ? (res.cwdIsDirectory ? 'directory' : 'not a directory') : 'missing'})`,
    `Git repo: ${
      res.isGitRepo
        ? `yes${res.gitBranch ? ` (branch: ${res.gitBranch})` : ''}${res.gitDirty !== undefined ? `, ${res.gitDirty ? 'dirty' : 'clean'}` : ''}`
        : 'no'
    }`,
    ...PREFLIGHT_BINARIES.map((bin) => {
      const st = res.binaries[bin];
      return `${bin}: ${st.available ? (st.version ?? 'available') : 'MISSING'}`;
    }),
  ];
  if (res.missing.length > 0) {
    lines.push(`Missing binaries: ${res.missing.join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * Create the headless-safe Constructive tool set served to external CLI harnesses
 * over loopback MCP: `create_plan`, `update_plan_step`, `clear_plan`, and `run_preflight`.
 */
export function createHeadlessMcpTools(opts: CreateHeadlessMcpToolsOptions): LoopbackMcpTool[] {
  const workspaceRoot = path.resolve(opts.cwd);
  let currentSteps: HeadlessPlanStep[] = [];

  const cloneSteps = (): HeadlessPlanStep[] => currentSteps.map((s) => ({ ...s }));

  const createPlanTool: LoopbackMcpTool = {
    name: 'create_plan',
    description:
      'Lay out an ordered list of steps for the current run. Call once when a request warrants multiple steps; calling again replaces the plan. Steps are referenced by 1-based number in update_plan_step.',
    inputSchema: CREATE_PLAN_SCHEMA,
    effectClass: 'none',
    async execute(input, ctx) {
      const rawSteps = input.steps;
      if (
        !Array.isArray(rawSteps) ||
        rawSteps.length === 0 ||
        rawSteps.some((item) => typeof item !== 'string' || item.trim().length === 0)
      ) {
        return errorResult('steps must be a non-empty array of non-empty strings');
      }
      const labels = (rawSteps as string[]).map((s) => s.trim());
      currentSteps = labels.map((label) => ({ label, status: 'pending' }));
      opts.onPlanEvent?.({
        kind: 'created',
        chatId: ctx.chatId ?? opts.chatId,
        steps: cloneSteps(),
      });
      const text = labels.map((step, i) => `${i + 1}. ${step}`).join('\n');
      return {
        content: [{ type: 'text', text: `Plan created:\n${text}` }],
        structuredContent: { steps: labels },
      };
    },
  };

  const updatePlanStepTool: LoopbackMcpTool = {
    name: 'update_plan_step',
    description:
      'Update the status of one plan step by its 1-based number (pending, in_progress, or done). Use as you progress through the plan created with create_plan.',
    inputSchema: UPDATE_PLAN_STEP_SCHEMA,
    effectClass: 'none',
    async execute(input, ctx) {
      const step = input.step;
      const status = input.status;
      if (typeof step !== 'number' || !Number.isInteger(step) || step < 1) {
        return errorResult('step must be a positive 1-based integer');
      }
      if (typeof status !== 'string' || !VALID_PLAN_STATUSES.has(status)) {
        return errorResult("status must be 'pending', 'in_progress', or 'done'");
      }
      const typedStatus = status as HeadlessPlanStepStatus;
      if (currentSteps.length === 0) {
        return errorResult('No plan exists yet. Call create_plan first.');
      }
      if (step > currentSteps.length) {
        return errorResult(`Step ${step} is out of range (plan has ${currentSteps.length} steps).`);
      }
      const target = currentSteps[step - 1];
      if (target) {
        target.status = typedStatus;
      }
      const total = currentSteps.length;
      opts.onPlanEvent?.({
        kind: 'step_updated',
        chatId: ctx.chatId ?? opts.chatId,
        step,
        status: typedStatus,
        ...(target ? { label: target.label } : {}),
        total,
        steps: cloneSteps(),
      });
      return {
        content: [{ type: 'text', text: `Step ${step} → ${typedStatus}` }],
        structuredContent: {
          step,
          status: typedStatus,
          ...(target ? { label: target.label, total } : {}),
        },
      };
    },
  };

  const clearPlanTool: LoopbackMcpTool = {
    name: 'clear_plan',
    description:
      'Remove the current plan entirely. Use when a plan is abandoned or no longer relevant.',
    inputSchema: CLEAR_PLAN_SCHEMA,
    effectClass: 'none',
    async execute(_input, ctx) {
      currentSteps = [];
      opts.onPlanEvent?.({
        kind: 'cleared',
        chatId: ctx.chatId ?? opts.chatId,
      });
      return {
        content: [{ type: 'text', text: 'Plan cleared.' }],
        structuredContent: { cleared: true },
      };
    },
  };

  const runPreflightTool: LoopbackMcpTool = {
    name: 'run_preflight',
    description:
      'Check headless workspace readiness: verify workspace directory, git repository/branch status, and availability of git, node, and pnpm.',
    inputSchema: RUN_PREFLIGHT_SCHEMA,
    effectClass: 'none',
    async execute(input, ctx) {
      ctx.reportProgress({ message: 'Running headless workspace preflight', step: 1, total: 1 });
      let targetCwd = workspaceRoot;
      if (typeof input.cwd === 'string' && input.cwd.trim().length > 0) {
        const requested = input.cwd.trim();
        if (path.resolve(requested) === workspaceRoot) {
          targetCwd = workspaceRoot;
        } else {
          try {
            const rel = path.isAbsolute(requested)
              ? path.relative(workspaceRoot, requested)
              : requested;
            if (rel.startsWith('..') || path.isAbsolute(rel)) {
              return errorResult(`path '${requested}' escapes workspace root`);
            }
            const jailed = await resolveJailedPath(workspaceRoot, rel);
            targetCwd = jailed.target;
          } catch (err) {
            return errorResult(err instanceof Error ? err.message : String(err));
          }
        }
      }
      const result = await runHeadlessPreflight(targetCwd, {
        checkBinary: opts.checkBinary,
        signal: ctx.signal,
      });
      return {
        content: [{ type: 'text', text: formatPreflightSummary(result) }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    },
  };

  return [createPlanTool, updatePlanStepTool, clearPlanTool, runPreflightTool];
}

export interface HeadlessMcpRegistryOptions {
  /** Optional pre-created `LoopbackMcpServer` (owned by caller; not closed by `close()`). */
  server?: LoopbackMcpServer;
  /** Options used when lazily creating an owned `LoopbackMcpServer`. */
  serverOptions?: LoopbackMcpServerOptions;
  /** Endpoint name advertised to CLI harnesses (defaults to `'constructive'`). */
  endpointName?: string;
  /** Custom tool factory; defaults to `createHeadlessMcpTools`. */
  createTools?: (ctx: { chatId: string; cwd: string }) => readonly LoopbackMcpTool[];
  /** Plan event observer forwarded to default `createHeadlessMcpTools`. */
  onPlanEvent?: HeadlessPlanEventHandler;
  /** Optional preflight binary checker override (for tests). */
  checkBinary?: PreflightBinaryChecker;
}

/**
 * Lazily starts a shared `LoopbackMcpServer` and registers isolated per-chat MCP
 * endpoints (each with its own 24-byte random bearer token) for external CLI harnesses.
 */
export class HeadlessMcpRegistry {
  private server: LoopbackMcpServer | undefined;
  private readonly ownsServer: boolean;
  private readonly serverOptions: LoopbackMcpServerOptions | undefined;
  private readonly endpointName: string | undefined;
  private readonly createTools:
    | ((ctx: { chatId: string; cwd: string }) => readonly LoopbackMcpTool[])
    | undefined;
  private readonly onPlanEvent: HeadlessPlanEventHandler | undefined;
  private readonly checkBinary: PreflightBinaryChecker | undefined;
  private readonly registeredChatIds = new Set<string>();
  private readonly endpointsByChat = new Map<string, LoopbackMcpEndpoint>();

  constructor(options: HeadlessMcpRegistryOptions = {}) {
    this.server = options.server;
    this.ownsServer = options.server === undefined;
    this.serverOptions = options.serverOptions;
    this.endpointName = options.endpointName;
    this.createTools = options.createTools;
    this.onPlanEvent = options.onPlanEvent;
    this.checkBinary = options.checkBinary;
  }

  isStarted(): boolean {
    return this.server?.isStarted() ?? false;
  }

  getServer(): LoopbackMcpServer | undefined {
    return this.server;
  }

  getEndpoint(chatId: string): LoopbackMcpEndpoint | undefined {
    return this.endpointsByChat.get(chatId);
  }

  async registerChat(
    chatId: string,
    cwd: string,
  ): Promise<{ endpoint: LoopbackMcpEndpoint; tools: readonly LoopbackMcpTool[] }> {
    if (!this.server) {
      this.server = new LoopbackMcpServer({
        serverName: this.endpointName ?? 'constructive',
        ...this.serverOptions,
      });
    }
    if (!this.server.isStarted()) {
      await this.server.start();
    }

    const tools = this.createTools
      ? this.createTools({ chatId, cwd })
      : createHeadlessMcpTools({
        cwd,
        chatId,
        onPlanEvent: this.onPlanEvent,
        checkBinary: this.checkBinary,
      });

    const endpoint = this.server.registerSession(chatId, tools, {
      ...(this.endpointName ? { name: this.endpointName } : {}),
      eager: true,
    });
    this.registeredChatIds.add(chatId);
    this.endpointsByChat.set(chatId, endpoint);
    return { endpoint, tools };
  }

  unregisterChat(chatId: string): boolean {
    this.registeredChatIds.delete(chatId);
    this.endpointsByChat.delete(chatId);
    return this.server?.unregisterSession(chatId) ?? false;
  }

  async close(): Promise<void> {
    for (const chatId of [...this.registeredChatIds]) {
      this.server?.unregisterSession(chatId);
    }
    this.registeredChatIds.clear();
    this.endpointsByChat.clear();
    if (this.ownsServer && this.server) {
      const owned = this.server;
      this.server = undefined;
      await owned.close();
    }
  }
}

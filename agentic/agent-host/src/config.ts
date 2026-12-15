// The host's own config: what the machine's owner decides about the agent that
// runs here — the gate's rules, how long an approval may wait, where the
// harness keeps its config and auth. It is a file on this machine, never
// something the relay sends: a compromised relay can open a session, but the
// verdict on what the agent may do without asking is decided here.
//
// Default location: `<appstash config dir>/agent-host.json`, beside the
// `constructive` CLI's own config (`~/.constructive/config/` on a typical
// install). Absent is fine — the defaults ask about everything — but a file
// that is present and malformed is refused, not skipped.

import { appstash, resolve } from 'appstash';
import { readFileSync } from 'fs';

export interface GateRule {
  /** Tool name, or `*` for every tool. */
  tool: string;
  decision: 'allow' | 'deny' | 'ask';
  reason?: string;
}

export interface GateConfig {
  rules?: GateRule[];
  /** Verdict when no rule matches. The gate defaults to `ask`. */
  defaultDecision?: 'allow' | 'deny' | 'ask';
}

export interface ApprovalsConfig {
  /** How long a question may wait on the run log before the host answers it. */
  timeoutMs: number;
  /** The answer the host gives past `timeoutMs`; a denial unless the owner says otherwise. */
  onTimeout: 'deny' | 'allow';
  /** How often the run log is polled for an answer. */
  intervalMs?: number;
}

export interface HostConfig {
  /** The appstash context whose `agent` credential the host signs with. */
  context?: string;
  /** The harness's own config/auth directory; the harness's default when unset. */
  agentDir?: string;
  gate: GateConfig;
  approvals: ApprovalsConfig;
}

/** Five minutes: long enough for a human to look, short enough to notice. */
export const DEFAULT_APPROVAL_TIMEOUT_MS = 5 * 60_000;

export const DEFAULT_HOST_CONFIG: HostConfig = {
  gate: {},
  approvals: { timeoutMs: DEFAULT_APPROVAL_TIMEOUT_MS, onTimeout: 'deny' }
};

export const HOST_CONFIG_FILE = 'agent-host.json';

export function defaultHostConfigPath(): string {
  return resolve(appstash('constructive'), 'config', HOST_CONFIG_FILE);
}

const DECISIONS = ['allow', 'deny', 'ask'] as const;

function fail(what: string): never {
  throw new Error(`agent-host config: ${what}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A parsed config document, checked field by field. */
export function parseHostConfig(raw: unknown): HostConfig {
  if (!isRecord(raw)) fail('the document must be an object');
  const config: HostConfig = {
    gate: {},
    approvals: { ...DEFAULT_HOST_CONFIG.approvals }
  };
  if (raw.context !== undefined) {
    if (typeof raw.context !== 'string' || raw.context.length === 0) {
      fail("'context' must be a non-empty string");
    }
    config.context = raw.context;
  }
  if (raw.agentDir !== undefined) {
    if (typeof raw.agentDir !== 'string' || raw.agentDir.length === 0) {
      fail("'agentDir' must be a non-empty string");
    }
    config.agentDir = raw.agentDir;
  }
  if (raw.gate !== undefined) {
    if (!isRecord(raw.gate)) fail("'gate' must be an object");
    if (raw.gate.defaultDecision !== undefined) {
      if (!DECISIONS.includes(raw.gate.defaultDecision as (typeof DECISIONS)[number])) {
        fail("'gate.defaultDecision' must be 'allow', 'deny' or 'ask'");
      }
      config.gate.defaultDecision = raw.gate.defaultDecision as GateConfig['defaultDecision'];
    }
    if (raw.gate.rules !== undefined) {
      if (!Array.isArray(raw.gate.rules)) fail("'gate.rules' must be an array");
      config.gate.rules = raw.gate.rules.map((rule: unknown, index): GateRule => {
        if (
          !isRecord(rule) ||
          typeof rule.tool !== 'string' ||
          rule.tool.length === 0 ||
          !DECISIONS.includes(rule.decision as (typeof DECISIONS)[number]) ||
          (rule.reason !== undefined && typeof rule.reason !== 'string')
        ) {
          fail(
            `'gate.rules[${index}]' must be { tool, decision } with decision 'allow', 'deny' or 'ask'`
          );
        }
        const reason = rule.reason;
        return {
          tool: rule.tool,
          decision: rule.decision as GateRule['decision'],
          ...(typeof reason === 'string' ? { reason } : {})
        };
      });
    }
  }
  if (raw.approvals !== undefined) {
    if (!isRecord(raw.approvals)) fail("'approvals' must be an object");
    const { timeoutMs, onTimeout, intervalMs } = raw.approvals;
    if (timeoutMs !== undefined) {
      if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        fail("'approvals.timeoutMs' must be a positive number of milliseconds");
      }
      config.approvals.timeoutMs = timeoutMs;
    }
    if (onTimeout !== undefined) {
      if (onTimeout !== 'deny' && onTimeout !== 'allow') {
        fail("'approvals.onTimeout' must be 'deny' or 'allow'");
      }
      config.approvals.onTimeout = onTimeout;
    }
    if (intervalMs !== undefined) {
      if (typeof intervalMs !== 'number' || !Number.isFinite(intervalMs) || intervalMs <= 0) {
        fail("'approvals.intervalMs' must be a positive number of milliseconds");
      }
      config.approvals.intervalMs = intervalMs;
    }
  }
  return config;
}

export interface LoadHostConfigOptions {
  /** An explicit path (`--config`) must exist; the default path may not. */
  explicit: boolean;
}

export function loadHostConfig(path: string, options: LoadHostConfigOptions): HostConfig {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' && !options.explicit) return DEFAULT_HOST_CONFIG;
    throw new Error(`agent-host config: cannot read ${path}: ${(err as Error).message}`, {
      cause: err
    });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`agent-host config: ${path} is not valid JSON: ${(err as Error).message}`, {
      cause: err
    });
  }
  return parseHostConfig(raw);
}

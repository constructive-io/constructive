// Runner configuration: a list of enrollments (one per relay/database this
// machine is enrolled in) plus the local policy. Loaded from a JSON file the
// machine's owner writes; malformed config is a deployment fault and throws.

import fs from 'fs';

import type { RunnerAlertConfig } from './alert';
import { RunnerPolicy } from './policy';

export interface Enrollment {
  /** The machine's identity at this relay. */
  machineId: string;
  /** Where to dial out to, e.g. wss://relay.example.com. */
  relayUrl: string;
  /** The static machine token for this enrollment. Never logged. */
  token: string;
  /** The database this enrollment belongs to. */
  database: string;
}

export interface RunnerConfig {
  enrollments: Enrollment[];
  policy: RunnerPolicy;
  alert?: RunnerAlertConfig;
}

function requireString(obj: Record<string, unknown>, key: string, where: string): string {
  const value = obj[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`machine-runner config: ${where} is missing '${key}'`);
  }
  return value;
}

function parseAlert(raw: unknown): RunnerAlertConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error("machine-runner config: 'alert' must be an object");
  }
  const alert = raw as Record<string, unknown>;
  const webhookUrl = requireString(alert, 'webhookUrl', 'alert');
  try {
    const url = new URL(webhookUrl);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
      throw new Error();
    }
  } catch {
    throw new Error("machine-runner config: 'alert.webhookUrl' must use http or https without embedded credentials");
  }
  const { headers, timeoutMs } = alert;
  if (headers !== undefined) {
    if (typeof headers !== 'object' || headers === null || Array.isArray(headers) ||
      Object.values(headers).some(value => typeof value !== 'string')) {
      throw new Error("machine-runner config: 'alert.headers' must be a string map");
    }
    try {
      new Headers(headers as Record<string, string>);
    } catch {
      throw new Error("machine-runner config: 'alert.headers' must contain valid HTTP headers");
    }
  }
  if (timeoutMs !== undefined &&
    (typeof timeoutMs !== 'number' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)) {
    throw new Error("machine-runner config: 'alert.timeoutMs' must be a positive timer interval in milliseconds");
  }
  return {
    webhookUrl,
    ...(headers === undefined ? {} : { headers: headers as Record<string, string> }),
    ...(timeoutMs === undefined ? {} : { timeoutMs: timeoutMs as number })
  };
}

export function parseRunnerConfig(raw: unknown): RunnerConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('machine-runner config: root must be an object');
  }
  const root = raw as Record<string, unknown>;
  if (!Array.isArray(root.enrollments) || root.enrollments.length === 0) {
    throw new Error("machine-runner config: 'enrollments' must be a non-empty array");
  }
  const enrollments = root.enrollments.map((entry, i): Enrollment => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`machine-runner config: enrollments[${i}] must be an object`);
    }
    const obj = entry as Record<string, unknown>;
    const where = `enrollments[${i}]`;
    return {
      machineId: requireString(obj, 'machineId', where),
      relayUrl: requireString(obj, 'relayUrl', where),
      token: requireString(obj, 'token', where),
      database: requireString(obj, 'database', where)
    };
  });
  const policy = root.policy;
  if (typeof policy !== 'object' || policy === null) {
    throw new Error("machine-runner config: 'policy' must be an object");
  }
  const policyObj = policy as Record<string, unknown>;
  if (
    !Array.isArray(policyObj.allowedCommands) ||
    policyObj.allowedCommands.some(c => typeof c !== 'string')
  ) {
    throw new Error("machine-runner config: 'policy.allowedCommands' must be a string array");
  }
  if (typeof policyObj.cwd !== 'string' || policyObj.cwd.length === 0) {
    throw new Error("machine-runner config: 'policy.cwd' is required");
  }
  return {
    enrollments,
    policy: policyObj as unknown as RunnerPolicy,
    ...(root.alert === undefined ? {} : { alert: parseAlert(root.alert) })
  };
}

export function loadRunnerConfig(path: string): RunnerConfig {
  let raw: string;
  try {
    raw = fs.readFileSync(path, 'utf8');
  } catch (err) {
    throw new Error(
      `machine-runner config: cannot read '${path}': ${err instanceof Error ? err.message : err}`
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `machine-runner config: '${path}' is not JSON: ${err instanceof Error ? err.message : err}`
    );
  }
  return parseRunnerConfig(parsed);
}

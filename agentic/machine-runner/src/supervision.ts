import fs from 'fs';

import { Heartbeat, RunnerHealth } from './heartbeat';

interface ServiceOptions {
  programArguments: readonly [string, ...string[]];
  environment?: Record<string, string>;
  workingDirectory?: string;
  stdoutPath?: string;
  stderrPath?: string;
}

export interface LaunchdOptions extends ServiceOptions {
  label: string;
  throttleInterval?: number;
}

export interface SystemdOptions extends ServiceOptions {
  description?: string;
  restartSec?: number;
  wantedBy?: string;
}

function xml(value: string): string {
  for (const char of value) {
    const point = char.codePointAt(0);
    if (point === 9 || point === 10 || point === 13 ||
      (point >= 0x20 && point <= 0xd7ff) || (point >= 0xe000 && point <= 0xfffd) || point >= 0x10000) {
      continue;
    }
    throw new Error('machine-runner: invalid character in launchd configuration');
  }
  const escapes: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
    '\r': '&#13;'
  };
  return value.replace(/[&<>"'\r]/g, char => escapes[char]);
}

export function renderLaunchdPlist(options: LaunchdOptions): string {
  const { label, programArguments, environment, workingDirectory, stdoutPath, stderrPath } = options;
  const string = (value: string) => `<string>${xml(value)}</string>`;
  const field = (key: string, value: string) => `  <key>${xml(key)}</key>${string(value)}`;
  const interval = options.throttleInterval ?? 10;
  if (!Number.isSafeInteger(interval) || interval < 0) {
    throw new Error('machine-runner: launchd throttle interval must be a non-negative integer');
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    field('Label', label),
    '  <key>KeepAlive</key><true/>',
    '  <key>RunAtLoad</key><true/>',
    `  <key>ThrottleInterval</key><integer>${interval}</integer>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    ...programArguments.map(arg => `    ${string(arg)}`),
    '  </array>',
    ...(environment ? [
      '  <key>EnvironmentVariables</key>',
      '  <dict>',
      ...Object.entries(environment).map(([key, value]) => `  ${field(key, value)}`),
      '  </dict>'
    ] : []),
    ...(workingDirectory === undefined ? [] : [field('WorkingDirectory', workingDirectory)]),
    ...(stdoutPath === undefined ? [] : [field('StandardOutPath', stdoutPath)]),
    ...(stderrPath === undefined ? [] : [field('StandardErrorPath', stderrPath)]),
    '</dict>',
    '</plist>',
    ''
  ].join('\n');
}

function systemdValue(value: string): string {
  if (/[\r\n\0]/.test(value) || /\\$/.test(value) || value.trim() !== value) {
    throw new Error('machine-runner: invalid value in systemd configuration');
  }
  return value.replace(/%/g, '%%');
}

function systemdArgument(value: string): string {
  if (value.includes('\0')) throw new Error('machine-runner: invalid systemd argument');
  return `"${value.replace(/[%\\"\n\r\t]/g, char => ({
    '%': '%%', '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t'
  })[char])}"`;
}

export function renderSystemdUnit(options: SystemdOptions): string {
  const { programArguments, environment, workingDirectory, stdoutPath, stderrPath } = options;
  const restartSec = options.restartSec ?? 5;
  if (!Number.isFinite(restartSec) || restartSec < 0) {
    throw new Error('machine-runner: systemd restart delay must be non-negative');
  }
  return [
    '[Unit]',
    `Description=${systemdValue(options.description ?? 'Constructive machine runner')}`,
    '',
    '[Service]',
    'Restart=always',
    `RestartSec=${restartSec}`,
    `ExecStart=:${programArguments.map(systemdArgument).join(' ')}`,
    ...(workingDirectory === undefined ? [] : [`WorkingDirectory=${systemdValue(workingDirectory)}`]),
    ...Object.entries(environment ?? {}).map(([key, value]) => {
      if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key)) {
        throw new Error('machine-runner: invalid systemd environment variable name');
      }
      return `Environment=${systemdArgument(`${key}=${value}`)}`;
    }),
    ...(stdoutPath === undefined ? [] : [`StandardOutput=append:${systemdValue(stdoutPath)}`]),
    ...(stderrPath === undefined ? [] : [`StandardError=append:${systemdValue(stderrPath)}`]),
    '',
    '[Install]',
    `WantedBy=${systemdValue(options.wantedBy ?? 'default.target')}`,
    ''
  ].join('\n');
}

export const HEARTBEAT_MAX_AGE_MS = 60_000;

export interface HeartbeatCheckOptions {
  maxAgeMs?: number;
  now?: () => number;
}

export type HeartbeatCheckResult =
  | { status: 'ok' | 'stale'; ageMs: number; pid: number; runners: RunnerHealth[]; reason?: string }
  | { status: 'missing' | 'invalid'; reason: string; ageMs?: never; pid?: never; runners?: never };

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isRunnerHealth(raw: unknown): raw is RunnerHealth {
  if (typeof raw !== 'object' || !raw) return false;
  const { machineId, state, since, detail } = raw as Partial<RunnerHealth>;
  return typeof machineId === 'string' && machineId.length > 0 &&
    ['connecting', 'connected', 'degraded', 'fatal'].some(value => value === state) &&
    isEpoch(since) && (detail === undefined || typeof detail === 'string');
}

export function checkHeartbeat(file: string, options: HeartbeatCheckOptions = {}): HeartbeatCheckResult {
  const { maxAgeMs = HEARTBEAT_MAX_AGE_MS, now = Date.now } = options;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) {
    throw new Error('machine-runner: heartbeat max age must be a positive number');
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'missing', reason: 'heartbeat file not found' };
    }
    return { status: 'invalid', reason: 'heartbeat file could not be read' };
  }
  let heartbeat: Partial<Heartbeat>;
  try {
    heartbeat = JSON.parse(raw);
  } catch {
    return { status: 'invalid', reason: 'heartbeat file is not JSON' };
  }
  if (!heartbeat || !isEpoch(heartbeat.pid) || heartbeat.pid === 0 ||
    !isEpoch(heartbeat.writtenAt) || !Array.isArray(heartbeat.runners) ||
    !heartbeat.runners.every(isRunnerHealth)) {
    return { status: 'invalid', reason: 'heartbeat data does not match the expected format' };
  }
  const ageMs = now() - heartbeat.writtenAt;
  if (ageMs < 0) return { status: 'invalid', reason: 'heartbeat timestamp is in the future' };
  const result = { ageMs, pid: heartbeat.pid, runners: heartbeat.runners };
  if (ageMs >= maxAgeMs) {
    return { ...result, status: 'stale', reason: `heartbeat is ${ageMs}ms old (limit ${maxAgeMs}ms)` };
  }
  return { ...result, status: 'ok' };
}

export interface WatchdogOptions extends HeartbeatCheckOptions {
  heartbeatFile: string;
  onStale?: (result: HeartbeatCheckResult) => void | Promise<void>;
}

export async function runWatchdog(options: WatchdogOptions): Promise<HeartbeatCheckResult> {
  const result = checkHeartbeat(options.heartbeatFile, options);
  if (result.status !== 'ok') await options.onStale?.(result);
  return result;
}

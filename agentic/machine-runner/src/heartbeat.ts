import fs from 'fs';
import path from 'path';

export type RunnerState = 'connecting' | 'connected' | 'degraded' | 'fatal';

export interface RunnerHealth {
  machineId: string;
  state: RunnerState;
  /** When the runner entered this state, in epoch ms. */
  since: number;
  /** Why it is not connected, in plain words. */
  detail?: string;
}

export interface Heartbeat {
  pid: number;
  /** When this was written, in epoch ms. A watchdog alerts when it goes stale. */
  writtenAt: number;
  runners: RunnerHealth[];
}

/** `<dir>/<config name>.heartbeat.json`, so runners sharing a directory each have their own. */
export function heartbeatPath(configPath: string): string {
  const { dir, name } = path.parse(configPath);
  return path.join(dir, `${name}.heartbeat.json`);
}

/** Replace the heartbeat file atomically, so a reader never sees half of one. */
export function writeHeartbeat(file: string, runners: RunnerHealth[]): void {
  const heartbeat: Heartbeat = { pid: process.pid, writtenAt: Date.now(), runners };
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(heartbeat)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

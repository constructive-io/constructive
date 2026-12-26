import type { ChildProcess } from 'node:child_process';

/**
 * Ends the commands an agent left in its process group when it exited: SIGTERM,
 * then SIGKILL after `graceMs`. Call it as the agent exits, before its pid can
 * name another group.
 */
export function endProcessGroup(agent: ChildProcess, graceMs: number): void {
  const { pid } = agent;
  if (pid === undefined) return;
  const signal = (name: NodeJS.Signals) => {
    try {
      return process.kill(-pid, name);
    } catch {
      return false;
    }
  };
  if (signal('SIGTERM')) setTimeout(() => signal('SIGKILL'), graceMs).unref();
}

import {
  GATE_DECISION_TYPE,
  parseSessionJsonl,
  projectSession,
  readAll,
  type RunEventRecord,
  type RunLogReadStore,
} from '@agentic-kit/run-log';
import { threadEntries, withReassembledRunLog } from '@agentic-kit/run-log-client';

function isGateDecision(entry: { type: string; message?: unknown }): boolean {
  const message = entry.message as { customType?: string } | undefined;
  return entry.type === 'message' && message?.customType === GATE_DECISION_TYPE;
}

/**
 * Returns true when an existing local JSONL session should NOT be overwritten:
 * either it already contains every remote entry id, or it has unsynced local
 * entries that are not present in the remote logs.
 */
export function shouldKeepLocalSession(text: string, logs: RunEventRecord[][]): boolean {
  if (!text.trim()) return false;
  const ids = new Set(
    parseSessionJsonl(text)
      .filter((entry) => entry.type !== 'session' && !isGateDecision(entry))
      .map((entry) => entry.id)
  );
  const remoteIds = new Set(
    threadEntries(logs)
      .filter((entry) => !isGateDecision(entry))
      .map((entry) => entry.id)
  );
  return [...remoteIds].every((id) => ids.has(id)) || [...ids].some((id) => !remoteIds.has(id));
}

/** Reads and reassembles all non-empty run logs for the given runs. */
export async function readRestoreLogs(
  runLog: RunLogReadStore,
  runs: readonly { id: string }[]
): Promise<RunEventRecord[][]> {
  const logical = withReassembledRunLog(runLog);
  const logs: RunEventRecord[][] = [];
  for (const run of runs) {
    const records = await readAll(logical, run.id);
    if (records.length) logs.push(records);
  }
  return logs;
}

/** Projects reassembled run logs into a single resumable JSONL session string. */
export function projectRestoredSession(
  logs: RunEventRecord[][],
  options: { sessionId: string; cwd?: string; timestamp: string }
): string {
  const [header] = projectSession(logs[0], options).entries;
  return [header, ...threadEntries(logs)].map((entry) => JSON.stringify(entry)).join('\n') + '\n';
}

// Tells the platform that a terminal was opened on this machine.

import fs from 'node:fs';
import path from 'node:path';

import { backoffDelay } from './backoff.js';
import { ABOUT_MACHINE, callPlatform, PlatformError } from './platform-call.js';
import { writePrivateJson } from './private-file.js';

interface Receipt {
  sessionId: string;
  startedAt: string;
}

export interface TerminalReceiptsOptions {
  apiUrl: string;
  /** What the platform's functions for machines begin with. */
  machines?: string;
  machineId: string;
  /** The machine's own secret. */
  secret: string;
  stateDir: string;
  log?: (message: string) => void;
  retryInitialMs?: number;
  retryMaxMs?: number;
}

const MAX_WAITING = 1_000;

/** What the platform did not take waits on disk. No terminal waits for any of this. */
export function createTerminalReceipts(options: TerminalReceiptsOptions) {
  const { apiUrl, machines = 'machines', machineId, secret, log = () => {} } = options;
  const file = path.join(options.stateDir, 'terminal-receipts.json');
  let waiting: Receipt[] = [];
  let isSending = false;
  let failures = 0;
  let retry: NodeJS.Timeout | undefined;
  const closing = new AbortController();

  try {
    if (fs.existsSync(file)) waiting = JSON.parse(fs.readFileSync(file, 'utf8')) as Receipt[];
  } catch (err) {
    log(`cannot read ${file}: ${(err as Error).message}`);
  }

  const keep = (receipts: Receipt[]): void => {
    waiting = receipts;
    try {
      writePrivateJson(file, waiting);
    } catch (err) {
      log(`cannot write ${file}: ${(err as Error).message}`);
    }
  };

  const flush = async (): Promise<void> => {
    if (isSending) return;
    isSending = true;
    clearTimeout(retry);
    for (let next = waiting[0]; next; next = waiting[0]) {
      const { sessionId } = next;
      try {
        const input = { machineId, secret, ...next };
        await callPlatform(apiUrl, `${machines}HostReportTerminal`, input, { signal: closing.signal });
        failures = 0;
      } catch (err) {
        // A machine that is refused waits until the relay takes it again.
        if (!(err instanceof PlatformError) || ABOUT_MACHINE.includes(err.code)) break;
        if (err.temporary) {
          if (failures === 0) log(`a terminal could not be reported, it is tried again: ${err.message}`);
          retry = setTimeout(flush, backoffDelay(failures, options.retryInitialMs, options.retryMaxMs));
          retry.unref();
          failures += 1;
          break;
        }
        log(`the platform does not take the receipt of terminal ${sessionId}: ${err.code}`);
      }
      keep(waiting.filter((receipt) => receipt.sessionId !== sessionId));
    }
    isSending = false;
  };

  return {
    add({ id, startedAt }: { id: string; startedAt: number }): void {
      const receipt = { sessionId: id, startedAt: new Date(startedAt).toISOString() };
      keep([...waiting, receipt].slice(-MAX_WAITING));
      void flush();
    },
    /** Tries again at once what waits. */
    flush,
    close: () => {
      clearTimeout(retry);
      closing.abort();
    },
  };
}

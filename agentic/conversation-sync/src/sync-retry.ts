import type { SyncStatusEvent } from './sync-status';
import type { SyncLogger } from './types';

export const SYNC_RETRY_DELAY_MS = 10 * 60_000;

/**
 * After a failed sync (`error` or `offline`), runs one full sync again after a
 * delay. A later failure schedules the next attempt; `idle` or `session-expired`
 * cancels the pending retry.
 */
export class SyncRetry {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private readonly run: () => Promise<void>;
  private readonly delayMs: number;
  private readonly logger?: SyncLogger;

  constructor(run: () => Promise<void>, delayMs = SYNC_RETRY_DELAY_MS, logger?: SyncLogger) {
    this.run = run;
    this.delayMs = delayMs;
    this.logger = logger;
  }

  note(event: SyncStatusEvent): void {
    if (this.closed) return;
    if (event.kind === 'error' || event.kind === 'offline') this.schedule();
    else if (event.kind === 'idle' || event.kind === 'session-expired') this.cancel();
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  close(): void {
    this.closed = true;
    this.cancel();
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run().catch((err) => {
        this.logger?.warn?.(
          `[conversation-sync] sync retry failed: ${err instanceof Error ? err.message : String(err)}`
        );
      });
    }, this.delayMs);
  }
}

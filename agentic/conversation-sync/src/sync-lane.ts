import { coalesceRuns } from './coalesce-runs';
import type { SyncStatusEvent } from './sync-status';
import { SyncWork } from './sync-work';

export interface SyncLaneDeps {
  /** Settles pending deletions; resolves the most actionable failure, or idle. */
  drainDeletions(): Promise<SyncStatusEvent>;
  /** Pushes conversations written while signed out; settles one status that includes `prior`. */
  pushPending(prior: SyncStatusEvent): Promise<void>;
  flushRunLog(): Promise<void>;
  /** Restores the account's threads this client is missing or behind on. */
  pullThreads(): Promise<unknown>;
  /** Restores only the conversations that changed since the last listing. */
  pullChanged(): Promise<unknown>;
  onStatus(event: SyncStatusEvent): void;
}

/**
 * The single lane for conversation sync with the backend. Jobs run one at a
 * time, and every job that pulls drains deletions first. So a pull sees either
 * a pending deletion (and skips what it covers) or a backend that no longer has
 * the thread; it can never list a thread that a drain then deletes under it.
 *
 *   full       drain -> push pending -> flush run log -> pull
 *   pull       drain -> pull
 *   poll       drain -> pull changed
 *   deletions  drain
 *   exclusive  one caller's job
 *
 * Calls of one job kind coalesce (see `coalesceRuns`); exclusive jobs do not.
 */
export class SyncLane {
  readonly full: () => Promise<void>;
  readonly pull: () => Promise<void>;
  readonly poll: () => Promise<void>;
  readonly deletions: () => Promise<void>;
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(deps: SyncLaneDeps, private readonly work = new SyncWork()) {
    // A drain failure is reported on its own only when no push follows to fold it
    // into one terminal status; success says nothing, so it can't hide a pending push.
    const reportFailure = (status: SyncStatusEvent) => {
      if (status.kind !== 'idle') deps.onStatus(status);
    };
    this.full = this.coalesce(() =>
      this.enqueue(async () => {
        await deps.pushPending(await deps.drainDeletions());
        await deps.flushRunLog();
        await deps.pullThreads();
      })
    );
    this.pull = this.coalesce(() =>
      this.enqueue(async () => {
        reportFailure(await deps.drainDeletions());
        await deps.pullThreads();
      })
    );
    this.poll = this.coalesce(() =>
      this.enqueue(async () => {
        reportFailure(await deps.drainDeletions());
        await deps.pullChanged();
      })
    );
    this.deletions = this.coalesce(() =>
      this.enqueue(async () => reportFailure(await deps.drainDeletions()))
    );
  }

  /**
   * Runs a job that must not interleave with a drain, such as tagging a thread
   * with a project, after the jobs queued before it. The job must not wait on
   * another lane job, because that one runs only after it.
   */
  exclusive<T>(job: () => Promise<T>): Promise<T> {
    if (this.isClosed()) return Promise.reject(new Error('sync lane is closed'));
    return this.work.run(() => this.enqueue(job));
  }

  close(): Promise<void> {
    this.closed = true;
    return this.work.idle();
  }

  private coalesce(run: () => Promise<void>): () => Promise<void> {
    const schedule = coalesceRuns(() => this.isClosed() ? Promise.resolve() : run());
    return () => this.isClosed() ? Promise.resolve() : this.work.track(schedule());
  }

  private isClosed(): boolean {
    return this.closed || this.work.closed;
  }

  // A failed job rejects its caller but never blocks the jobs queued after it.
  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.tail.then(job);
    this.tail = run.catch(() => {});
    return run;
  }
}

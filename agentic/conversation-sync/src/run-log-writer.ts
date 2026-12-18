import { SUPPORTED_PI_TRANSCRIPT_VERSION } from '@agentic-kit/run-log';
import { isTerminalStatus, type RunPatch, type RunStatus } from '@agentic-kit/run-log-client';

import { conversationLink, type GoneThreadOutcome, isHeld } from './conversation-link';
import { KeyedQueue } from './keyed-queue';
import {
  afterLinkChange,
  afterTurn,
  BARE_SESSION,
  ChatSlots,
  laneOf,
  type OpenedRunLog,
  type OpenRun,
  openRun,
  openSession,
  type RunLogLane,
  type SlotMove,
  type SlotState,
} from './run-log-slots';
import {
  RunLogEventStore,
  RunLogPaused,
  type RunLogSeed,
  type RunLogStoreClient,
  seedRunLogStore,
} from './run-log-store';
import {
  classifySyncError,
  describeSyncError,
  type SyncErrorClassifier,
  type SyncStatusEvent,
} from './sync-status';
import { SyncWork } from './sync-work';
import {
  assertNever,
  type ConversationRecord,
  PLACEMENT_CLOUD,
  PLACEMENT_LOCAL,
  type RemoteRun,
  type RunLogSyncClient,
  type SyncClock,
  type SyncLogger,
  systemClock,
} from './types';

/** Minimal thread-source contract used by `RunLogWriter` (implemented by `ConversationSyncService`). */
export interface RunThreadSource {
  ensureThread(conversationId: string): Promise<string | null>;
  settleGoneThread(conversationId: string, err: unknown): Promise<GoneThreadOutcome>;
  claimThreadMachine?(conversationId: string): Promise<void>;
}

/** Minimal conversation store contract for `RunLogWriter`. */
export interface RunLogConversationStorePort {
  get(id: string): ConversationRecord | undefined;
  all(): ConversationRecord[];
  setRunLog(
    id: string,
    runId: string | null,
    threadId?: string
  ): Promise<ConversationRecord | undefined> | ConversationRecord | undefined;
}

export type RunAuthResult =
  | { client: RunLogSyncClient; userId: string }
  | { fail: SyncStatusEvent | null };

export interface RunLogWriterDeps {
  conversations: RunLogConversationStorePort;
  chatSync: RunThreadSource;
  /** Resolves an authorized run-log client for `conversationId`, or `{ fail: null }` for benign skips. */
  authorizeRun(conversationId: string): RunAuthResult;
  onStatus?: (event: SyncStatusEvent) => void;
  /** Closes the conversation's session so its next prompt reopens it with a lane. */
  closeSession?: (conversationId: string) => void;
  classifyError?: SyncErrorClassifier;
  clock?: SyncClock;
  logger?: SyncLogger;
  transcriptVersion?: number;
}

/** Minimal session lifecycle event subset handled by `RunLogWriter.onEvent`. */
export type RunLifecycleEvent =
  | { type: 'agent_start' }
  | { type: 'agent_settled' }
  | { type: 'auto_retry_end'; success: boolean; finalError?: string }
  | { type: string };

type Opened = { state: SlotState; lane: OpenedRunLog | null };
const NO_LANE: Opened = { state: BARE_SESSION, lane: null };

/** Another executor drives the run when the row says so (e.g. Cloud). */
export function isHandedOff(remote: Pick<RemoteRun, 'placement'>): boolean {
  return remote.placement !== PLACEMENT_LOCAL;
}

/**
 * Crash recovery at boot: parks orphaned local `running`/`pending` runs back to
 * `idle` while keeping `runId` so reopening adopts them. Clears terminal or
 * vanished run records.
 */
export async function recoverStaleRuns(
  deps: Pick<RunLogWriterDeps, 'conversations' | 'authorizeRun' | 'logger'>,
  busy: (conversationId: string) => boolean
): Promise<void> {
  for (const chat of deps.conversations.all()) {
    const runId = chat.runId;
    if (!runId || busy(chat.id)) continue;
    if (chat.placement === PLACEMENT_CLOUD) continue;
    const auth = deps.authorizeRun(chat.id);
    if ('fail' in auth) continue;
    try {
      const remote = await auth.client.getRun(runId);
      if (!remote || isTerminalStatus(remote.status)) {
        await deps.conversations.setRunLog(chat.id, null);
        continue;
      }
      if (remote.placement !== PLACEMENT_LOCAL) continue;
      if (remote.status === 'running' || remote.status === 'pending') {
        await auth.client.updateRun(runId, { status: 'idle' });
      }
    } catch (err) {
      deps.logger?.warn?.(
        `[conversation-sync] stale run recovery failed for ${chat.id}: ${describeSyncError(err)}`
      );
    }
  }
}

/**
 * Manages the local `agent_run` lifecycle for open conversations:
 * - adopts an existing adoptable run (seeding `seq` + `seen`) or mints a new one
 * - drives `pending -> running -> idle` per turn, parking on close/quit
 * - pauses mirroring when a run is handed off to another executor (e.g. Cloud)
 * - closes/reopens sessions when a conversation's linked thread changes
 * - recovers stale runs at boot
 */
export class RunLogWriter {
  private readonly deps: RunLogWriterDeps;
  private readonly clock: SyncClock;
  private readonly transcriptVersion: number;
  private readonly slots = new ChatSlots();
  private readonly queue = new KeyedQueue();
  private closeTask?: Promise<void>;
  private readonly parkingDrains = new Set<OpenRun>();

  constructor(deps: RunLogWriterDeps, private readonly work = new SyncWork()) {
    this.deps = deps;
    this.clock = deps.clock ?? systemClock;
    this.transcriptVersion = deps.transcriptVersion ?? SUPPORTED_PI_TRANSCRIPT_VERSION;
  }

  open(conversationId: string): Promise<OpenedRunLog | null> {
    if (this.isClosed()) return Promise.resolve(null);
    const slot = this.slots.get(conversationId);
    switch (slot.kind) {
      case 'open':
        return Promise.resolve(this.laneFor(conversationId, slot.run));
      case 'opening':
        return slot.opened;
      case 'idle':
      case 'bare':
      case 'parking': {
        const opened = this.work.run(() => this.openAndEnter(conversationId));
        this.slots.moveTo(conversationId, { kind: 'opening', opened });
        return opened;
      }
      default:
        return assertNever(slot);
    }
  }

  private async openAndEnter(conversationId: string): Promise<OpenedRunLog | null> {
    try {
      let opened = await this.openFresh(conversationId);
      if (laneOf(opened.state) !== this.laneThread(conversationId)) {
        opened = await this.openFresh(conversationId);
      }
      this.slots.moveTo(conversationId, opened.state);
      return opened.lane;
    } catch (err) {
      this.slots.moveTo(conversationId, { kind: 'idle' });
      throw err;
    }
  }

  private async openFresh(conversationId: string): Promise<Opened> {
    await this.queue.idle(conversationId);
    if (this.heldNow(conversationId)) return NO_LANE;
    const auth = this.deps.authorizeRun(conversationId);
    if ('fail' in auth) {
      if (auth.fail) this.report(conversationId, auth.fail);
      return NO_LANE;
    }
    try {
      const run =
        (await this.adoptRun(conversationId, auth.client)) ??
        (await this.mintRun(conversationId, auth.client));
      return run ? { state: openSession(run), lane: this.laneFor(conversationId, run) } : NO_LANE;
    } catch (err) {
      const outcome = await this.deps.chatSync.settleGoneThread(conversationId, err);
      switch (outcome) {
        case 'held':
          return NO_LANE;
        case 'unchanged':
          this.fail(conversationId, err);
          return NO_LANE;
        default:
          return assertNever(outcome);
      }
    }
  }

  private async adoptRun(
    conversationId: string,
    client: RunLogSyncClient
  ): Promise<OpenRun | null> {
    const recorded = this.deps.conversations.get(conversationId)?.runId;
    if (!recorded) return null;
    const remote = await client.getRun(recorded);
    if (!remote || isTerminalStatus(remote.status)) {
      await this.deps.conversations.setRunLog(conversationId, null);
      return null;
    }
    const seed = await seedRunLogStore(client, remote);
    if (!seed.headerFirst) {
      await this.deps.conversations.setRunLog(conversationId, null);
      return null;
    }
    const run = this.trackRun(conversationId, remote, seed);
    if (isHandedOff(remote)) {
      run.handedOff = true;
      this.reportHandoff(conversationId, run);
    }
    return run;
  }

  private async mintRun(
    conversationId: string,
    client: RunLogSyncClient
  ): Promise<OpenRun | null> {
    if (this.deps.conversations.get(conversationId)?.placement === PLACEMENT_CLOUD) return null;
    const threadId = await this.deps.chatSync.ensureThread(conversationId);
    if (!threadId) return null;
    const remote = await client.createRun({
      threadId,
      status: 'pending',
      placement: PLACEMENT_LOCAL,
      startedAt: new Date(this.clock.now()).toISOString(),
    });
    const linked = await this.deps.conversations.setRunLog(conversationId, remote.id, threadId);
    if (linked?.runId !== remote.id) return null;
    return this.trackRun(conversationId, remote, { seq: remote.lastEventSeq ?? 0, seen: new Set() });
  }

  private trackRun(
    conversationId: string,
    remote: RemoteRun,
    seed: Pick<RunLogSeed, 'seq' | 'seen'>
  ): OpenRun {
    const run: OpenRun = {
      runId: remote.id,
      threadId: remote.threadId,
      status: remote.status,
      store: new RunLogEventStore({
        runId: remote.id,
        seq: seed.seq,
        seen: seed.seen,
        transcriptVersion: this.transcriptVersion,
        client: () => this.clientFor(conversationId, run),
        canAppend: () => this.canAppend(run),
        admit: () => this.admit(conversationId, run),
        onWritten: () => {
          if (!run.skippedEntry) this.onWritten(conversationId);
        },
        onRejected: (error) => {
          run.skippedEntry = true;
          this.fail(conversationId, error);
        },
      }, this.work),
      handedOff: false,
      reportedHandoff: false,
      warnedFailure: false,
      skippedEntry: false,
    };
    return run;
  }

  attach(conversationId: string, lane: RunLogLane): void {
    if (this.isClosed()) return;
    const run = openRun(this.slots.get(conversationId));
    if (run) run.lane = lane;
  }

  onEvent(conversationId: string, event: RunLifecycleEvent): void {
    if (this.isClosed()) return;
    const slot = this.slots.get(conversationId);
    switch (slot.kind) {
      case 'open':
      case 'bare':
        if (slot.kind === 'open') this.onRunEvent(conversationId, slot.run, event);
        if (event.type === 'agent_start' || event.type === 'agent_settled') {
          this.move(conversationId, afterTurn(this.slots.get(conversationId), event.type === 'agent_start'));
        }
        return;
      case 'idle':
      case 'opening':
      case 'parking':
        return;
      default:
        assertNever(slot);
    }
  }

  private onRunEvent(conversationId: string, run: OpenRun, event: RunLifecycleEvent): void {
    switch (event.type) {
      case 'agent_start':
        delete run.error;
        run.turn = this.refreshPlacement(conversationId, run);
        void this.work.run(() => this.setStatus(conversationId, run, 'running'));
        break;
      case 'agent_settled':
        run.reportedHandoff = false;
        run.warnedFailure = false;
        run.skippedEntry = false;
        void this.work.run(() => this.setStatus(conversationId, run, 'idle'));
        break;
      case 'auto_retry_end': {
        const retryEvent = event as { type: 'auto_retry_end'; success: boolean; finalError?: string };
        if (!retryEvent.success) run.error = retryEvent.finalError ?? 'agent run failed';
        break;
      }
    }
  }

  linkChanged(conversationId: string): void {
    if (this.isClosed()) return;
    this.move(
      conversationId,
      afterLinkChange(this.slots.get(conversationId), this.laneThread(conversationId))
    );
  }

  park(conversationId: string): Promise<void> {
    return this.isClosed() ? Promise.resolve() : this.work.run(() => this.parkSession(conversationId));
  }

  private async parkSession(conversationId: string): Promise<void> {
    const slot = this.slots.get(conversationId);
    switch (slot.kind) {
      case 'open':
        break;
      case 'bare':
        this.slots.moveTo(conversationId, { kind: 'idle' });
        return;
      case 'idle':
      case 'opening':
      case 'parking':
        return;
      default:
        assertNever(slot);
    }
    const { run } = slot;
    this.slots.moveTo(conversationId, { kind: 'parking', run });
    await this.queue.run(conversationId, async () => {
      if (!this.mirrors(conversationId, run)) return;
      this.parkingDrains.add(run);
      try {
        await this.drain(conversationId, run);
      } finally {
        this.parkingDrains.delete(run);
      }
      if (run.handedOff) return;
      const auth = this.deps.authorizeRun(conversationId);
      if ('fail' in auth) return;
      const patch: RunPatch = run.error
        ? { status: 'failed', finishedAt: new Date(this.clock.now()).toISOString(), error: run.error }
        : { status: 'idle' };
      try {
        if (patch.status !== run.status) await auth.client.updateRun(run.runId, patch);
        run.status = patch.status!;
        if (isTerminalStatus(patch.status!)) await this.deps.conversations.setRunLog(conversationId, null);
      } catch (err) {
        this.fail(conversationId, err);
      }
    });
    const now = this.slots.get(conversationId);
    if (now.kind === 'parking' && now.run === run) this.slots.moveTo(conversationId, { kind: 'idle' });
  }

  async parkAll(): Promise<void> {
    await Promise.all(this.slots.openChats().map((id) => this.park(id)));
  }

  flush(conversationId?: string): Promise<void> {
    return this.isClosed() ? Promise.resolve() : this.work.run(() => this.flushSessions(conversationId));
  }

  private async flushSessions(conversationId?: string): Promise<void> {
    for (const id of conversationId ? [conversationId] : this.slots.openChats()) {
      const run = openRun(this.slots.get(id));
      if (run) await this.queue.run(id, () => this.drain(id, run));
    }
  }

  recoverStale(): Promise<void> {
    if (this.isClosed()) return Promise.resolve();
    return this.work.run(() => recoverStaleRuns(this.deps, (id) => {
      const { kind } = this.slots.get(id);
      return kind === 'open' || kind === 'opening';
    }));
  }

  close(): Promise<void> {
    this.closeTask ??= this.work.idle().then(async () => {
      await Promise.all(this.slots.openChats().map((id) => this.parkSession(id)));
      await this.work.idle();
    });
    return this.closeTask;
  }

  private isClosed(): boolean {
    return this.work.closed || this.closeTask !== undefined;
  }

  private canAppend(run: OpenRun): boolean {
    return !this.isClosed() || this.parkingDrains.has(run);
  }

  private laneFor(conversationId: string, run: OpenRun): OpenedRunLog {
    return {
      runId: run.runId,
      store: run.store,
      transcriptVersion: this.transcriptVersion,
      onError: (err) => {
        if (!(err instanceof RunLogPaused)) this.fail(conversationId, err);
      },
    };
  }

  private clientFor(conversationId: string, run: OpenRun): RunLogStoreClient | null {
    if (!this.canAppend(run)) return null;
    if (!this.mirrors(conversationId, run)) return null;
    const auth = this.deps.authorizeRun(conversationId);
    if (!('fail' in auth)) return auth.client;
    if (auth.fail) this.report(conversationId, auth.fail);
    return null;
  }

  private async admit(conversationId: string, run: OpenRun): Promise<boolean> {
    await run.turn;
    if (!run.handedOff) return true;
    this.reportHandoff(conversationId, run);
    return false;
  }

  private reportHandoff(conversationId: string, run: OpenRun): void {
    if (run.reportedHandoff) return;
    run.reportedHandoff = true;
    this.report(conversationId, {
      kind: 'error',
      message: `run ${run.runId} is executing remotely; local run mirroring is paused`,
    });
  }

  private onWritten(conversationId: string): void {
    if (this.slots.setDegraded(conversationId, false)) this.emit({ kind: 'idle' });
  }

  private async drain(conversationId: string, run: OpenRun): Promise<void> {
    try {
      await run.lane?.flush();
    } catch (err) {
      if (!(err instanceof RunLogPaused)) this.fail(conversationId, err);
    }
  }

  private async refreshPlacement(conversationId: string, run: OpenRun): Promise<void> {
    if (!openRun(this.slots.get(conversationId)) || !this.mirrors(conversationId, run)) return;
    const auth = this.deps.authorizeRun(conversationId);
    if ('fail' in auth) return;
    try {
      const remote = await auth.client.getRun(run.runId);
      if (!remote) return;
      run.handedOff = isHandedOff(remote);
      if (run.handedOff) this.reportHandoff(conversationId, run);
    } catch (err) {
      this.fail(conversationId, err);
    }
  }

  private setStatus(conversationId: string, run: OpenRun, status: RunStatus): Promise<void> {
    return this.queue.run(conversationId, async () => {
      await run.turn;
      if (run.handedOff || !openRun(this.slots.get(conversationId)) || !this.mirrors(conversationId, run)) {
        return;
      }
      if (status === 'running') {
        void this.deps.chatSync.claimThreadMachine?.(conversationId)?.catch((): void => {});
      }
      if (run.status === status) return;
      const auth = this.deps.authorizeRun(conversationId);
      if ('fail' in auth) return;
      try {
        await auth.client.updateRun(run.runId, { status });
        run.status = status;
      } catch (err) {
        this.fail(conversationId, err);
      }
    });
  }

  private report(conversationId: string, event: SyncStatusEvent): void {
    this.slots.setDegraded(conversationId, true);
    this.emit(event);
  }

  private fail(conversationId: string, err: unknown): void {
    this.report(conversationId, classifySyncError(err, this.deps.classifyError));
    const run = openRun(this.slots.get(conversationId));
    if (run?.warnedFailure) return;
    if (run) run.warnedFailure = true;
    this.deps.logger?.warn?.(
      `[conversation-sync] run log write failed for ${conversationId}: ${describeSyncError(err)}`
    );
  }

  private emit(event: SyncStatusEvent): void {
    if (!this.isClosed()) this.deps.onStatus?.(event);
  }

  private laneThread(conversationId: string): string | undefined {
    const chat = this.deps.conversations.get(conversationId);
    if (!chat || chat.placement === PLACEMENT_CLOUD) return undefined;
    const link = conversationLink(chat);
    return link.kind === 'linked' ? link.threadId : undefined;
  }

  private mirrors(conversationId: string, run: OpenRun): boolean {
    return run.threadId === this.laneThread(conversationId);
  }

  private heldNow(conversationId: string): boolean {
    const chat = this.deps.conversations.get(conversationId);
    return !!chat && isHeld(chat);
  }

  private move(conversationId: string, { slot, close }: SlotMove): void {
    this.slots.set(conversationId, slot);
    if (close) this.deps.closeSession?.(conversationId);
  }
}

import {
  canKeepHeld,
  conversationLink,
  type GoneThreadOutcome,
  heldOn,
  isThreadGone,
  nextSyncStep,
  type PushStart,
  type SyncOrder,
} from './conversation-link';
import {
  classifySyncError,
  describeSyncError,
  isDuplicateKeyError,
  moreActionable,
  SYNC_IDLE,
  type SyncErrorClassifier,
  type SyncStatusEvent,
} from './sync-status';
import { SyncWork } from './sync-work';
import {
  machineTags,
  projectTags,
  type ThreadMachine,
  type ThreadProject,
} from './thread-tags';
import type { ThreadDeletions } from './thread-deletions';
import {
  assertNever,
  type ConversationRecord,
  PLACEMENT_CLOUD,
  type ProjectRecord,
  type SyncClock,
  type SyncLogger,
  type SyncScope,
  systemClock,
  type ThreadSyncClient,
} from './types';

export type SyncAgainResult =
  | { kind: 'revived' }
  | { kind: 'kept' }
  | { kind: 'unreachable' }
  | { kind: 'unchanged' };

export interface SyncAuthContext {
  client: ThreadSyncClient;
  scope: SyncScope;
  endpointKey: string;
}

export type SyncAuthResult =
  | SyncAuthContext
  | { fail: SyncStatusEvent; emit: boolean };

export interface ApplySyncStateInput {
  remoteId: string;
  ownerId: string;
  syncedAt: number;
  sentTitle?: string;
  startedFrom: PushStart;
}

export interface ConversationStorePort {
  get(id: string): ConversationRecord | undefined;
  all(): ConversationRecord[];
  setDirty(id: string, dirty: boolean): Promise<void> | void;
  applySyncState(id: string, input: ApplySyncStateInput): Promise<boolean> | boolean;
  holdSync(id: string, startedFrom: PushStart): Promise<boolean> | boolean;
  clearSyncHold(id: string, threadId: string, listedAt: number): Promise<boolean> | boolean;
  keepHeld(
    id: string,
    threadId: string | undefined,
    retire: (threadIds: string[]) => Promise<void>
  ): Promise<boolean> | boolean;
}

export interface PushProjectStorePort {
  get(id: string): ProjectRecord | undefined;
  hasStoredProject(id: string): boolean;
}

export interface ConversationSyncDeps {
  order?: SyncOrder;
  conversations: ConversationStorePort;
  projects: PushProjectStorePort;
  deletions: Pick<ThreadDeletions, 'covers' | 'record' | 'requestDrain' | 'retire'>;
  /**
   * Resolves credentials for the active workspace, or a status indicating why
   * sync cannot run (`emit: false` for benign skips like signed-out; `emit: true`
   * for missing/expired credentials).
   */
  getAuth(): SyncAuthResult;
  /** Optional database resolver wrapper around `createThread`. */
  withSyncDatabase?: <T>(
    conversation: ConversationRecord,
    auth: SyncAuthContext,
    write: (databaseId?: string) => Promise<T>
  ) => Promise<T>;
  /** Enrolled host machine id stamped on local creates/turns (never Cloud). */
  getHostMachineId?: () => string | null;
  onStatus?: (event: SyncStatusEvent) => void;
  classifyError?: SyncErrorClassifier;
  clock?: SyncClock;
  logger?: SyncLogger;
}

export interface SyncConversationOptions {
  silent?: boolean;
}

type ThreadLookup =
  | { kind: 'found'; at: number; scope: SyncScope }
  | { kind: 'not-found'; scope: SyncScope }
  | { kind: 'failed'; fail: SyncStatusEvent; emit: boolean };

const UNCHANGED: SyncAgainResult = { kind: 'unchanged' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Owner of the remote `agent_thread` row for each local conversation: creates
 * it with single-flight coalescing, keeps title/tags/machine current, holds on
 * missing threads, supports Keep/revive, and reconciles dirty conversations.
 */
export class ConversationSyncService {
  private readonly deps: ConversationSyncDeps;
  private readonly clock: SyncClock;
  private readonly threadCreates = new Map<string, Promise<string | null>>();
  private readonly claimedMachineByThread = new Map<string, string>();

  constructor(deps: ConversationSyncDeps, private readonly work = new SyncWork()) {
    this.deps = deps;
    this.clock = deps.clock ?? systemClock;
  }

  private emit(event: SyncStatusEvent): void {
    this.deps.onStatus?.(event);
  }

  private settle(
    event: SyncStatusEvent,
    opts: SyncConversationOptions,
    emit = true
  ): SyncStatusEvent {
    if (emit && !opts.silent) this.emit(event);
    return event;
  }

  private claimKey(endpointKey: string, threadId: string): string {
    return `${endpointKey}::${threadId}`;
  }

  private isClaimed(endpointKey: string, threadId: string, machineId: string): boolean {
    return this.claimedMachineByThread.get(this.claimKey(endpointKey, threadId)) === machineId;
  }

  private ownsConversation(chat: ConversationRecord, scope: SyncScope): boolean {
    if (chat.ownerId && chat.ownerId !== scope.userId) return false;
    if (chat.projectId) {
      if (this.deps.projects.get(chat.projectId)) return true;
      if (this.deps.projects.hasStoredProject(chat.projectId)) return false;
    }
    if (!chat.scope) return true;
    return chat.scope.userId === scope.userId && chat.scope.network === scope.network;
  }

  private credentials(chat: ConversationRecord): SyncAuthResult {
    const auth = this.deps.getAuth();
    if ('fail' in auth) return auth;
    if (!this.ownsConversation(chat, auth.scope)) return { fail: SYNC_IDLE, emit: false };
    return auth;
  }

  private async authorize(chat: ConversationRecord): Promise<SyncAuthResult> {
    const auth: SyncAuthResult =
      conversationLink(chat).kind === 'held'
        ? { fail: SYNC_IDLE, emit: false }
        : this.credentials(chat);
    if ('fail' in auth) await this.deps.conversations.setDirty(chat.id, true);
    return auth;
  }

  private projectFor(chat: ConversationRecord): ThreadProject | undefined {
    if (!chat.projectId) return undefined;
    const project = this.deps.projects.get(chat.projectId);
    return {
      id: chat.projectId,
      name: project?.name ?? chat.projectId,
      databaseId: project?.databaseId,
    };
  }

  private selfMachineFor(chat: ConversationRecord): ThreadMachine | undefined {
    if (chat.placement === PLACEMENT_CLOUD) return undefined;
    const machineId = this.deps.getHostMachineId?.() ?? null;
    return machineId ? { machineId, agentMode: 'embedded' } : undefined;
  }

  private tagsFor(chat: ConversationRecord, machine?: ThreadMachine): string[] {
    const project = this.projectFor(chat);
    return [...(project ? projectTags(project) : []), ...machineTags(machine)];
  }

  /**
   * Ensures a remote thread exists for the conversation. Benign skips resolve
   * `null`; network/backend errors throw so callers can surface them.
   */
  ensureThread(conversationId: string): Promise<string | null> {
    return this.work.closed ? Promise.resolve(null) : this.work.run(() => this.ensure(conversationId));
  }

  private async ensure(conversationId: string): Promise<string | null> {
    const chat = this.deps.conversations.get(conversationId);
    if (!chat) return null;
    const auth = await this.authorize(chat);
    if ('fail' in auth) return null;
    const thread = await this.resolveThread(chat, auth);
    return thread?.id ?? null;
  }

  private async resolveThread(
    chat: ConversationRecord,
    auth: SyncAuthContext
  ): Promise<{ id: string; created: boolean } | null> {
    const link = conversationLink(this.deps.conversations.get(chat.id) ?? chat);
    switch (link.kind) {
      case 'linked':
        return { id: link.threadId, created: false };
      case 'held':
        return null;
      case 'local':
        break;
      default:
        return assertNever(link);
    }

    const inflight = this.threadCreates.get(chat.id);
    if (inflight) {
      const id = await inflight;
      return id ? { id, created: false } : null;
    }

    let sentTitle = chat.title;
    let sentMachine: ThreadMachine | undefined;

    const createWithDb = async (databaseId?: string) => {
      const current = this.deps.conversations.get(chat.id) ?? chat;
      sentTitle = current.title;
      const selfMachine = this.selfMachineFor(current);
      sentMachine = selfMachine;
      const baseInput = {
        title: current.title,
        tags: this.tagsFor(current, selfMachine),
        machine: selfMachine,
        ...(databaseId ? { databaseId } : {}),
      };
      const reuseChatId =
        !current.ownerId &&
        UUID_RE.test(current.id) &&
        !this.deps.deletions.covers(auth.scope, current.id);
      if (!reuseChatId) return auth.client.createThread(baseInput);
      try {
        return await auth.client.createThread({ id: current.id, ...baseInput });
      } catch (err) {
        if (isDuplicateKeyError(err)) return auth.client.createThread(baseInput);
        throw err;
      }
    };

    const runCreate = this.deps.withSyncDatabase
      ? this.deps.withSyncDatabase(chat, auth, createWithDb)
      : createWithDb(this.projectFor(chat)?.databaseId);

    const task = runCreate
      .then(async (remote) => {
        const key = this.claimKey(auth.endpointKey, remote.id);
        if (sentMachine) this.claimedMachineByThread.set(key, sentMachine.machineId);
        const linked = await this.deps.conversations.applySyncState(chat.id, {
          remoteId: remote.id,
          ownerId: auth.scope.userId,
          syncedAt: this.clock.now(),
          sentTitle,
          startedFrom: { threadId: undefined },
        });
        if (linked) return remote.id;
        this.claimedMachineByThread.delete(key);
        await this.abandonThread(remote.id, chat.id, auth.scope);
        return null;
      })
      .finally(() => this.threadCreates.delete(chat.id));

    this.threadCreates.set(chat.id, task);
    const id = await task;
    return id ? { id, created: true } : null;
  }

  private async abandonThread(
    threadId: string,
    conversationId: string,
    scope: SyncScope
  ): Promise<void> {
    await this.deps.deletions.record([{ kind: 'thread', threadId }], scope);
    this.deps.deletions.requestDrain();
    this.deps.logger?.info?.(
      `[conversation-sync] conversation ${conversationId} moved on while its thread ${threadId} was created`
    );
  }

  /**
   * Upserts a conversation's thread metadata (title, tags, machine).
   * Never throws to the local hot path; returns the terminal status event.
   */
  syncConversation(
    conversationId: string,
    opts: SyncConversationOptions = {}
  ): Promise<SyncStatusEvent> {
    return this.work.closed
      ? Promise.resolve(SYNC_IDLE)
      : this.work.run(() => this.syncOne(conversationId, opts));
  }

  private async syncOne(
    conversationId: string,
    opts: SyncConversationOptions
  ): Promise<SyncStatusEvent> {
    const chat = this.deps.conversations.get(conversationId);
    if (!chat) return SYNC_IDLE;
    const auth = await this.authorize(chat);
    if ('fail' in auth) return this.settle(auth.fail, opts, auth.emit);
    if (!opts.silent) this.emit({ kind: 'syncing' });
    try {
      const thread = await this.resolveThread(chat, auth);
      if (!thread) return this.settle(SYNC_IDLE, opts);
      if (!thread.created) {
        const current = this.deps.conversations.get(conversationId) ?? chat;
        const sendTitle = conversationLink(current).titlePending;
        const start: PushStart = { threadId: thread.id };
        const isCloud = current.placement === PLACEMENT_CLOUD;
        const selfMachine = this.selfMachineFor(current);
        const claimed =
          selfMachine && this.isClaimed(auth.endpointKey, thread.id, selfMachine.machineId)
            ? selfMachine
            : undefined;
        const updated = await auth.client.updateThread(thread.id, {
          ...(sendTitle ? { title: current.title } : {}),
          tags: this.tagsFor(current, claimed),
          ...(isCloud ? { machine: null } : {}),
        });
        if (updated) {
          if (isCloud) {
            this.claimedMachineByThread.delete(this.claimKey(auth.endpointKey, thread.id));
          }
          await this.deps.conversations.applySyncState(conversationId, {
            remoteId: thread.id,
            ownerId: auth.scope.userId,
            syncedAt: this.clock.now(),
            ...(sendTitle ? { sentTitle: current.title } : {}),
            startedFrom: start,
          });
        } else {
          await this.hold(conversationId, start);
        }
      }
      return this.settle(SYNC_IDLE, opts);
    } catch (err) {
      await this.deps.conversations.setDirty(conversationId, true);
      this.deps.logger?.warn?.(
        `[conversation-sync] sync failed for ${conversationId}: ${describeSyncError(err)}`
      );
      return this.settle(classifySyncError(err, this.deps.classifyError), opts);
    }
  }

  /**
   * Best-effort turn-start attribution: stamps this enrolled host's machineId +
   * `agentMode: 'embedded'` once per `(endpointKey, threadId, machineId)`.
   */
  claimThreadMachine(conversationId: string): Promise<void> {
    return this.work.closed ? Promise.resolve() : this.work.run(() => this.claimMachine(conversationId));
  }

  private async claimMachine(conversationId: string): Promise<void> {
    try {
      const chat = this.deps.conversations.get(conversationId);
      if (!chat) return;
      const selfMachine = this.selfMachineFor(chat);
      const link = conversationLink(chat);
      if (!selfMachine || link.kind !== 'linked') return;
      const auth = this.credentials(chat);
      if ('fail' in auth) return;
      if (this.isClaimed(auth.endpointKey, link.threadId, selfMachine.machineId)) return;
      const updated = await auth.client.updateThread(link.threadId, {
        tags: this.tagsFor(chat, selfMachine),
        machine: selfMachine,
      });
      if (updated) {
        this.claimedMachineByThread.set(
          this.claimKey(auth.endpointKey, link.threadId),
          selfMachine.machineId
        );
      }
    } catch (err) {
      this.deps.logger?.warn?.(
        `[conversation-sync] claiming thread machine failed for ${conversationId}: ${describeSyncError(err)}`
      );
    }
  }

  /**
   * Called when a run open fails: if the error says the thread is gone, runs a
   * silent sync to confirm and hold the conversation. Never rejects.
   */
  async settleGoneThread(conversationId: string, err: unknown): Promise<GoneThreadOutcome> {
    if (this.work.closed) return 'unchanged';
    const threadId = this.deps.conversations.get(conversationId)?.remoteId;
    if (!threadId || !isThreadGone(err, threadId)) return 'unchanged';
    await this.syncConversation(conversationId, { silent: true }).catch(() => SYNC_IDLE);
    const after = this.deps.conversations.get(conversationId);
    if (!after) return 'unchanged';
    const link = conversationLink(after);
    switch (link.kind) {
      case 'held':
        return 'held';
      case 'linked':
      case 'local':
        return 'unchanged';
      default:
        return assertNever(link);
    }
  }

  /**
   * Keep a conversation held on `threadId`: checks if the thread came back
   * (`revived`), otherwise retires it and links a fresh thread (`kept`).
   */
  syncAgain(
    conversationId: string,
    threadId: string | undefined
  ): Promise<SyncAgainResult> {
    return this.work.closed
      ? Promise.resolve(UNCHANGED)
      : this.work.run(() => this.keepOrRevive(conversationId, threadId));
  }

  private async keepOrRevive(
    conversationId: string,
    threadId: string | undefined
  ): Promise<SyncAgainResult> {
    const chat = this.deps.conversations.get(conversationId);
    if (!chat || !canKeepHeld(chat) || !heldOn(conversationLink(chat), threadId)) {
      return UNCHANGED;
    }
    if (threadId) {
      const lookup = await this.lookUpThread(chat, threadId);
      if (this.work.closed) return UNCHANGED;
      if (lookup.kind === 'failed') {
        this.settle(lookup.fail, {}, lookup.emit);
        return { kind: 'unreachable' };
      }
      if (this.deps.deletions.covers(lookup.scope, threadId, chat.projectId)) return UNCHANGED;
      if (lookup.kind === 'found') {
        if (!(await this.deps.conversations.clearSyncHold(conversationId, threadId, lookup.at))) {
          return UNCHANGED;
        }
        await this.syncConversation(conversationId);
        return { kind: 'revived' };
      }
    }
    const kept = await this.deps.conversations.keepHeld(conversationId, threadId, (ids) =>
      this.deps.deletions.retire(ids)
    );
    if (!kept) return UNCHANGED;
    await this.syncConversation(conversationId);
    return { kind: 'kept' };
  }

  private async lookUpThread(chat: ConversationRecord, threadId: string): Promise<ThreadLookup> {
    const auth = this.credentials(chat);
    if ('fail' in auth) return { kind: 'failed', fail: auth.fail, emit: auth.emit };
    const at = this.deps.order?.next() ?? nextSyncStep();
    try {
      const found = await auth.client.getThread(threadId);
      return found ? { kind: 'found', at, scope: auth.scope } : { kind: 'not-found', scope: auth.scope };
    } catch (err) {
      this.deps.logger?.warn?.(
        `[conversation-sync] looking up thread ${threadId} failed: ${describeSyncError(err)}`
      );
      return {
        kind: 'failed',
        fail: classifySyncError(err, this.deps.classifyError),
        emit: true,
      };
    }
  }

  private async hold(conversationId: string, start: PushStart): Promise<void> {
    if (!(await this.deps.conversations.holdSync(conversationId, start))) return;
    this.deps.logger?.info?.(
      `[conversation-sync] conversation ${conversationId} stopped syncing: its thread is gone`
    );
  }

  /**
   * Pushes every owned, non-held local or dirty conversation to the backend and
   * settles one terminal status folded with `prior` (typically the deletion drain outcome).
   */
  reconcile(prior: SyncStatusEvent = SYNC_IDLE): Promise<void> {
    return this.work.closed ? Promise.resolve() : this.work.run(() => this.reconcilePending(prior));
  }

  private async reconcilePending(prior: SyncStatusEvent): Promise<void> {
    const auth = this.deps.getAuth();
    if ('fail' in auth) {
      this.emit({ kind: 'session-expired' });
      return;
    }

    const pending = this.deps.conversations.all().filter((c) => {
      const link = conversationLink(c);
      return (
        link.kind !== 'held' &&
        (link.dirty || link.kind === 'local') &&
        this.ownsConversation(c, auth.scope)
      );
    });
    if (pending.length === 0) {
      this.emit(prior);
      return;
    }
    this.deps.logger?.info?.(
      `[conversation-sync] reconciling ${pending.length} pending conversation(s)`
    );
    this.emit({ kind: 'syncing' });

    let worst = moreActionable(SYNC_IDLE, prior);
    for (const chat of pending) {
      worst = moreActionable(worst, await this.syncConversation(chat.id, { silent: true }));
    }
    this.emit(worst);
  }
}

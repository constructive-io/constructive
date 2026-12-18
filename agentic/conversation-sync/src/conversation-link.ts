import { describeSyncError } from './sync-status';
import {
  assertNever,
  type ConversationRecord,
  PLACEMENT_CLOUD,
} from './types';

/** What a failed run open did to the conversation: held because its thread is gone, or nothing. */
export type GoneThreadOutcome = 'held' | 'unchanged';

/**
 * A new run copies the scope of its thread in a backend insert trigger
 * (`agent_run_inherit_from_parent`). When no thread with that id is visible,
 * the trigger raises "Parent not found: <thread id>".
 */
export function isThreadGone(err: unknown, threadId: string): boolean {
  return describeSyncError(err).includes(`Parent not found: ${threadId}`);
}

/** True while the conversation does not sync: its thread is gone, and the user has not decided. */
export function isHeld(chat: Pick<ConversationRecord, 'syncHold'> | undefined): boolean {
  return !!chat?.syncHold;
}

/**
 * True when "Keep and sync again" can keep the held conversation. A Cloud
 * conversation's history is the run log of its gone thread, with no local copy,
 * so Keep would keep nothing: a held Cloud conversation can only be deleted.
 */
export function canKeepHeld(
  chat: Pick<ConversationRecord, 'syncHold' | 'placement'> | undefined
): boolean {
  return isHeld(chat) && chat?.placement !== PLACEMENT_CLOUD;
}

type ThreadPart = { threadId: string; syncedAt?: number; runId?: string };

/** `dirty`: a push is owed. `titlePending`: a local rename that no push carried yet. */
export type LinkFlags = { dirty: boolean; titlePending: boolean };

export type ConversationLink = (
  | { kind: 'local' }
  | ({ kind: 'linked' } & ThreadPart)
  | ({ kind: 'held' } & Partial<ThreadPart>)
) &
  LinkFlags;

export interface SyncOrder {
  next(): number;
}

/** Orders holds and listings sharing the same in-memory conversation store. */
export function createSyncOrder(): SyncOrder {
  let step = 0;
  return { next: () => ++step };
}

const defaultSyncOrder = createSyncOrder();

/** Legacy process-local ordering shared with hosts that do not supply a counter. */
export function nextSyncStep(): number {
  return defaultSyncOrder.next();
}

const flagsOf = (link: ConversationLink): LinkFlags => ({
  dirty: link.dirty,
  titlePending: link.titlePending,
});

const nonEmpty = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

export type LinkFields = Pick<
  ConversationRecord,
  'remoteId' | 'syncHold' | 'runId' | 'syncedAt' | 'dirty' | 'titlePending'
>;

export function conversationLink(chat: LinkFields): ConversationLink {
  const flags: LinkFlags = {
    dirty: chat.dirty === true,
    titlePending: chat.titlePending === true,
  };
  const threadId = nonEmpty(chat.remoteId);
  if (!threadId) return isHeld(chat) ? { kind: 'held', ...flags } : { kind: 'local', ...flags };
  const runId = nonEmpty(chat.runId);
  const thread: ThreadPart = {
    threadId,
    ...(typeof chat.syncedAt === 'number' ? { syncedAt: chat.syncedAt } : {}),
    ...(runId ? { runId } : {}),
  };
  return isHeld(chat)
    ? { kind: 'held', ...thread, ...flags }
    : { kind: 'linked', ...thread, ...flags };
}

/** Projects a `ConversationLink` back onto the flat fields of a conversation record. */
export function withLink<T extends LinkFields>(chat: T, link: ConversationLink): T {
  const {
    remoteId: _thread,
    syncHold: _hold,
    runId: _run,
    syncedAt: _seen,
    dirty: _dirty,
    titlePending: _titlePending,
    ...rest
  } = chat;
  const next = {
    ...rest,
    ...(link.dirty || chat.dirty !== undefined ? { dirty: link.dirty } : {}),
    ...(link.titlePending ? { titlePending: true } : {}),
  };
  switch (link.kind) {
    case 'local':
      return next as T;
    case 'linked':
      return { ...next, ...threadFields(link) } as T;
    case 'held':
      return { ...next, syncHold: 'thread-gone' as const, ...threadFields(link) } as T;
    default:
      return assertNever(link);
  }
}

function threadFields(part: Partial<ThreadPart>): Partial<LinkFields> {
  if (!part.threadId) return {};
  return {
    remoteId: part.threadId,
    ...(part.syncedAt !== undefined ? { syncedAt: part.syncedAt } : {}),
    ...(part.runId ? { runId: part.runId } : {}),
  };
}

/** Where a push started: the thread the conversation linked (none for a create). */
export type PushStart = { threadId: string | undefined };

/**
 * True while the conversation still links the thread a push started from. A push's
 * result, a link or a hold, lands only then, so one that comes back after a
 * Keep changes nothing.
 */
export function pushLands(chat: LinkFields, start: PushStart): boolean {
  return threadOf(conversationLink(chat)).threadId === start.threadId;
}

/**
 * A push linked the thread; a rename it did not carry is all that is still
 * owed. A run of another thread does not carry over, and a held conversation
 * stays held: only the user or a pull ends a hold.
 */
export function afterSync(
  link: ConversationLink,
  threadId: string,
  syncedAt: number,
  titlePending: boolean
): ConversationLink {
  const previous = threadOf(link);
  const flags: LinkFlags = { dirty: titlePending, titlePending };
  const thread = {
    threadId,
    syncedAt,
    ...(previous.threadId === threadId && previous.runId ? { runId: previous.runId } : {}),
  };
  return link.kind === 'held'
    ? { kind: 'held', ...thread, ...flags }
    : { kind: 'linked', ...thread, ...flags };
}

/** A local rename: a push is owed, and it carries the title. */
export function afterRename(link: ConversationLink): ConversationLink {
  return { ...link, dirty: true, titlePending: true };
}

/** A conversation moved to another project: a push is owed to carry the new tags. */
export function afterMove(link: ConversationLink): ConversationLink {
  return { ...link, dirty: true };
}

/**
 * The thread and its run are forgotten, if the conversation still links `threadId`.
 * A held conversation stays held without a thread so it does not recreate a
 * thread with the project's tag.
 */
export function afterUnlink(
  link: ConversationLink,
  threadId: string | undefined
): ConversationLink | undefined {
  if (threadOf(link).threadId !== threadId) return undefined;
  return link.kind === 'held'
    ? { kind: 'held', ...flagsOf(link) }
    : { kind: 'local', ...flagsOf(link) };
}

/** The push that found the thread gone did not land, so a push is owed. */
export function afterHold(link: ConversationLink): ConversationLink | undefined {
  if (link.kind === 'held') return undefined;
  return { kind: 'held', ...threadOf(link), ...flagsOf(link), dirty: true };
}

/**
 * A pull's listing or Keep's lookup found `threadId`, the thread the conversation
 * is held on, so it is alive: the link stays, and `dirty` sends what changed
 * during the hold.
 */
export function afterHoldCleared(
  link: ConversationLink,
  threadId: string
): ConversationLink | undefined {
  if (!heldOn(link, threadId)) return undefined;
  return { kind: 'linked', ...threadOf(link), threadId, ...flagsOf(link), dirty: true };
}

/** True while the conversation is held on `threadId`, the thread the user decided on. */
export function heldOn(link: ConversationLink, threadId: string | undefined): boolean {
  return link.kind === 'held' && link.threadId === threadId;
}

/** The user kept the conversation held on `threadId`: the gone thread and its run go. */
export function afterKeep(
  link: ConversationLink,
  threadId: string | undefined
): ConversationLink | undefined {
  return heldOn(link, threadId) ? { kind: 'local', ...flagsOf(link) } : undefined;
}

/**
 * A pull's listed title applies only while the conversation links that thread,
 * is not held, and has no local rename still to push.
 */
export function takesListedTitle(link: ConversationLink, threadId: string): boolean {
  return link.kind === 'linked' && link.threadId === threadId && !link.titlePending;
}

/** Attach or detach the open run. A conversation with no thread has no run. */
export function withRun(
  link: ConversationLink,
  runId: string | null,
  threadId?: string
): ConversationLink | undefined {
  if (runId && threadId !== undefined && threadOf(link).threadId !== threadId) return undefined;
  switch (link.kind) {
    case 'local':
      return undefined;
    case 'linked': {
      if ((link.runId ?? null) === runId) return undefined;
      const { runId: _old, ...rest } = link;
      return runId ? { ...rest, runId } : rest;
    }
    case 'held': {
      if (!link.threadId || (link.runId ?? null) === runId) return undefined;
      const { runId: _old, ...rest } = link;
      return runId ? { ...rest, runId } : rest;
    }
    default:
      return assertNever(link);
  }
}

/** A pull restored the thread into this conversation. A hold set meanwhile stays. */
export function afterRestore(
  link: ConversationLink | undefined,
  input: Pick<ConversationRecord, 'remoteId' | 'syncedAt' | 'runId'>
): ConversationLink {
  const flags: LinkFlags = link ? flagsOf(link) : { dirty: false, titlePending: false };
  const threadId = nonEmpty(input.remoteId);
  const thread = threadId
    ? {
        threadId,
        ...(input.syncedAt !== undefined ? { syncedAt: input.syncedAt } : {}),
        ...(nonEmpty(input.runId) ? { runId: input.runId } : {}),
      }
    : undefined;
  if (link?.kind === 'held') return { kind: 'held', ...thread, ...flags };
  return thread ? { kind: 'linked', ...thread, ...flags } : { kind: 'local', ...flags };
}

function threadOf(link: ConversationLink): Partial<ThreadPart> {
  switch (link.kind) {
    case 'local':
      return {};
    case 'linked':
    case 'held':
      return {
        ...(link.threadId ? { threadId: link.threadId } : {}),
        ...(link.syncedAt !== undefined ? { syncedAt: link.syncedAt } : {}),
        ...(link.runId ? { runId: link.runId } : {}),
      };
    default:
      return assertNever(link);
  }
}

export function sameLinkFields(a: LinkFields, b: LinkFields): boolean {
  return (
    a.remoteId === b.remoteId &&
    a.syncHold === b.syncHold &&
    a.runId === b.runId &&
    a.syncedAt === b.syncedAt &&
    a.dirty === b.dirty &&
    a.titlePending === b.titlePending
  );
}

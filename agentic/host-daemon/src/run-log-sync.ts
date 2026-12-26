// Writes the chats of a machine into the platform's run log, without a sign-in.
//
// `machinesHostOpenTask` trades the machine's secret for a token that writes one
// run and lasts minutes; `machinesHostAppend` and `machinesHostSetState` take only
// that token. What is still to be sent is whatever a chat holds and the state file
// does not list, so an outage or a restart needs nothing of its own. Turns never
// wait for any of this.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  CHUNK_TYPE,
  fitRunLogEntry,
  PI_TRANSCRIPT_FORMAT,
  SUPPORTED_PI_TRANSCRIPT_VERSION,
  type TranscriptEntry,
} from '@agentic-kit/run-log';
import { hashMachineToken } from '@constructive-db/machine-protocol/token.js';

import { backoffDelay } from './backoff.js';
import { RunLogProjector } from './drivers/index.js';
import type { BackgroundSyncMirror } from './host-engine.js';
import { ABOUT_MACHINE, callPlatform, PlatformError } from './platform-call.js';
import { writePrivateJson } from './private-file.js';
import { type RunLogFact, runLogFacts } from './run-log-entries.js';
import type { HostChatSnapshot, HostWorkspace } from './types.js';

type RunStatus = 'running' | 'waiting' | 'idle';

/** What the next process has to know. It holds nothing that was said, and no secret. */
interface SavedChat extends SavedRun {
  /** Keys of the entries that are never sent again. */
  done: string[];
}

interface SavedRun {
  /** The open run. Made here, so a call without an answer can be repeated. */
  runId?: string;
  /** The run has its session header, always its first entry. */
  hasHeader?: boolean;
  /** The last turn the platform heard of. */
  turnId?: string;
  /** The last entry the platform took, the parent of the next one. */
  tail?: string;
  lastActiveAt: number;
  /** The chat is gone; its run is still to be ended. */
  deleted?: boolean;
}

interface ChatLog {
  id: string;
  saved: SavedRun;
  done: Set<string>;
  latest?: { snapshot: HostChatSnapshot; workspace: HostWorkspace };
  /** The last turn since the host started. */
  turnId?: string;
  /** Only in memory. Kept past its end: it can still say that a run is over. */
  token?: string;
  renewAt: number;
  /** What the platform was last told about the open run. */
  told: { status?: RunStatus; contentSync?: boolean };
  /** An entry too large for one call, without the parts that arrived. */
  upload?: { key: string; parts: TranscriptEntry[] };
  /** How many events go into a call: one after the platform failed on some, then twice as many each time. */
  batchLimit: number;
  /** How often the platform failed on the next entry alone while it took others. */
  refusals: number;
  /** The platform does not know the chat on this machine. Holds until the turn changes. */
  refusedIn?: string | null;
  /** Somebody ended the run on the platform; the session next to it is still open. */
  isOver: boolean;
  working?: Promise<void>;
  again: boolean;
  failures: number;
  retry?: NodeJS.Timeout;
}

interface Batch {
  events: object[];
  bytes: number;
  /** The entries that are complete with this batch. */
  finished: Array<{ key: string; entryId: string }>;
  /** What is left of the last entry. */
  upload?: ChatLog['upload'];
}

export interface RunLogSyncOptions {
  apiUrl: string;
  /** What the platform's functions for machines begin with. */
  machines?: string;
  machineId: string;
  /** The machine's own secret. */
  secret: string;
  /** Folder of the state file. Without it nothing survives a restart. */
  stateDir?: string;
  /** Ends the turn of a chat whose run somebody ended on the platform. */
  interrupt: (chatId: string) => unknown;
  log?: (message: string) => void;
  retryInitialMs?: number;
  retryMaxMs?: number;
}

export interface RunLogSync extends BackgroundSyncMirror {
  /** The platform may take calls again: try at once what waits. */
  resume(): void;
  /** Sends what waits now. Resolves when that is done or has failed. */
  flush(): Promise<void>;
  /** `flush` for at most `limitMs`; nothing is sent after it. */
  close(limitMs?: number): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const MAX_BATCH_EVENTS = 200;
/** The API takes bodies of 100 KiB. */
const MAX_BATCH_BYTES = 90_000;
/** Before an entry is left out. The pauses in between add up to about two minutes. */
const MAX_REFUSALS = 8;
const RENEW_BEFORE_S = 180;
const HOUR_MS = 60 * 60_000;
const IDLE_RUN_MS = 24 * HOUR_MS;

const statusOf = ({ activeTurnId, pendingApprovals }: HostChatSnapshot): RunStatus =>
  pendingApprovals.length > 0 ? 'waiting' : activeTurnId ? 'running' : 'idle';

/** Failures of an append that say nothing about its entries. */
const NOT_THE_ENTRIES = [
  ...ABOUT_MACHINE,
  'UNREACHABLE',
  'TASK_CREDENTIAL_INVALID',
  'RUN_CLOSED',
  'CONTENT_SYNC_OFF',
];

const codeOf = (err: unknown): string | undefined =>
  err instanceof PlatformError ? err.code : undefined;

/** Postgres takes neither a zero character nor half of a surrogate pair in JSON. */
function storable(entry: TranscriptEntry): TranscriptEntry {
  const json = JSON.stringify(entry);
  // An even number of backslashes before it are text, not part of the escape.
  const clean = json.replace(/(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f]..)/g, '$1\ufffd');
  return clean === json ? entry : (JSON.parse(clean) as TranscriptEntry);
}

const eventOf = (key: string, entry: TranscriptEntry) => ({
  key,
  recordedAt: entry.timestamp,
  transcriptFormat: PI_TRANSCRIPT_FORMAT,
  transcriptVersion: SUPPORTED_PI_TRANSCRIPT_VERSION,
  entry,
});

/**
 * The platform takes each key once. A long entry can be cut in other places after a
 * restart, because its parent changed, so the key of a piece names its text too.
 */
const keyOf = (part: TranscriptEntry): string =>
  part.customType === CHUNK_TYPE
    ? `${part.id}:${crypto.createHash('sha256').update(JSON.stringify(part.data)).digest('hex').slice(0, 16)}`
    : String(part.id);

export function createRunLogSync(options: RunLogSyncOptions): RunLogSync {
  const { apiUrl, machines = 'machines', machineId, secret, interrupt, log = () => {} } = options;
  const file = options.stateDir && path.join(options.stateDir, 'run-log.json');
  const chats = new Map<string, ChatLog>();
  const closing = new AbortController();
  /** `machine`: until the relay takes the machine again. `database`: until a restart. */
  let blocked: 'machine' | 'database' | undefined;

  const call = <T>(verb: string, input: object, select?: string): Promise<T> =>
    callPlatform<T>(apiUrl, `${machines}Host${verb}`, { ...input }, { select, signal: closing.signal });

  const addChat = (id: string, saved: SavedChat): ChatLog => {
    const { done, ...run } = saved;
    const chat: ChatLog = {
      id,
      saved: run,
      done: new Set(done),
      renewAt: 0,
      told: {},
      isOver: false,
      batchLimit: MAX_BATCH_EVENTS,
      refusals: 0,
      again: false,
      failures: 0,
    };
    chats.set(id, chat);
    return chat;
  };

  const save = (): void => {
    if (!file) return;
    const state = [...chats.values()].map(({ id, saved, done }) => [id, { ...saved, done: [...done] }]);
    writePrivateJson(file, Object.fromEntries(state));
  };

  const load = (): void => {
    if (!file || !fs.existsSync(file)) return;
    try {
      const state = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, SavedChat>;
      for (const [id, saved] of Object.entries(state)) addChat(id, saved);
    } catch (err) {
      const kept = `${file}.corrupt-${Date.now()}`;
      fs.renameSync(file, kept);
      log(`cannot load ${file} (${(err as Error).message}); moved to ${kept}`);
    }
  };

  /** A run begins with a turn. What is left of a turn whose run is over waits for the next one. */
  const startRun = (chat: ChatLog): void => {
    if (chat.saved.runId || !chat.turnId || chat.turnId === chat.saved.turnId) return;
    chat.saved.runId = crypto.randomUUID();
    chat.saved.lastActiveAt = Date.now();
    // That is how the platform makes one.
    chat.told = { status: 'running' };
    save();
  };

  const forgetRun = (chat: ChatLog): void => {
    const { turnId, tail, lastActiveAt, deleted } = chat.saved;
    chat.saved = { turnId, tail, lastActiveAt };
    chat.token = undefined;
    chat.renewAt = 0;
    chat.told = {};
    chat.upload = undefined;
    chat.isOver = false;
    if (deleted) chats.delete(chat.id);
    else startRun(chat);
    save();
  };

  /** Without `contentSync` the platform keeps what it was told before. */
  const openTask = async (chat: ChatLog, contentSync?: boolean): Promise<void> => {
    const token = `task-${crypto.randomBytes(32).toString('hex')}`;
    const askedAt = Date.now();
    const { expiresInSeconds } = await call<{ expiresInSeconds: number }>(
      'OpenTask',
      {
        machineId,
        secret,
        threadId: chat.id,
        runId: chat.saved.runId,
        tokenHash: hashMachineToken(token),
        contentSync,
      },
      '{ expiresInSeconds }',
    );
    chat.token = token;
    chat.renewAt = askedAt + (expiresInSeconds - RENEW_BEFORE_S) * 1_000;
    if (contentSync !== undefined) chat.told.contentSync = contentSync;
  };

  /** Ends the run on the platform, or only the session next to it if the run is over. */
  const endRun = async (chat: ChatLog): Promise<void> => {
    const end = () => call('SetState', { token: chat.token, status: 'succeeded', final: true });
    try {
      if (!chat.token) {
        if (chat.isOver) return forgetRun(chat);
        await openTask(chat, chat.latest?.snapshot.chat.contentSync);
      }
      await end().catch(async (err) => {
        if (codeOf(err) !== 'TASK_CREDENTIAL_INVALID' || chat.isOver) throw err;
        await openTask(chat);
        await end();
      });
    } catch (err) {
      if (!(err instanceof PlatformError) || err.temporary || ABOUT_MACHINE.includes(err.code)) throw err;
      if (err.code === 'RUN_CLOSED' && chat.token && !chat.isOver) {
        chat.isOver = true;
        return endRun(chat);
      }
    }
    forgetRun(chat);
  };

  /** What every run begins with. */
  const headerOf = ({ id, saved, latest }: ChatLog, timestamp = Date.now()) => {
    const header = new RunLogProjector().recordSessionHeader(latest!.workspace.cwd, { id, timestamp });
    return eventOf(`${saved.runId}:header`, { ...header });
  };

  const nextBatch = (chat: ChatLog): Batch | undefined => {
    const { snapshot } = chat.latest!;
    const facts = runLogFacts(snapshot, machineId).filter(({ key }) => !chat.done.has(key));
    if (facts.length === 0) return undefined;
    // The rest of a large entry goes first, or its parent would no longer be the last one.
    const started = facts.findIndex(({ key }) => key === chat.upload?.key);
    if (started > 0) facts.unshift(...facts.splice(started, 1));

    const batch: Batch = { events: [], bytes: 0, finished: [] };
    /** Says no when the batch is full. */
    const add = (event: object): boolean => {
      const bytes = Buffer.byteLength(JSON.stringify(event)) + 1;
      const { length } = batch.events;
      if (length === chat.batchLimit || (length > 0 && batch.bytes + bytes > MAX_BATCH_BYTES)) {
        return false;
      }
      batch.events.push(event);
      batch.bytes += bytes;
      return true;
    };

    if (!chat.saved.hasHeader) add(headerOf(chat, facts[0].at));

    let parentId = chat.saved.tail ?? null;
    const partsOf = (fact: RunLogFact): TranscriptEntry[] => {
      if (chat.upload?.key === fact.key) return chat.upload.parts;
      const projector = new RunLogProjector({ idGenerator: () => `${chat.id}:${fact.key}` });
      fact.write(projector);
      return fitRunLogEntry(storable({ ...projector.getEntries()[0], parentId }));
    };
    for (const fact of facts) {
      const parts = partsOf(fact);
      const full = parts.findIndex((part) => !add(eventOf(keyOf(part), part)));
      if (full !== -1) {
        if (full > 0) batch.upload = { key: fact.key, parts: parts.slice(full) };
        break;
      }
      // The reference to the parts has the id of the entry, and comes last.
      parentId = String(parts.at(-1)!.id);
      batch.finished.push({ key: fact.key, entryId: parentId });
    }
    return batch;
  };

  /**
   * An entry the platform fails on must not hold up the rest for ever. It is sent
   * alone and left out in the end, but only while the platform still takes the header,
   * which it has already: otherwise the trouble is not the entry.
   */
  const append = async (chat: ChatLog, { events, finished, upload }: Batch): Promise<void> => {
    const send = (some: object[]) =>
      call('Append', { token: chat.token, events: some }, '{ accepted }');
    try {
      await send(events);
    } catch (err) {
      const code = codeOf(err);
      if (!code || NOT_THE_ENTRIES.includes(code)) throw err;
      const isRefusal = code === 'ENTRY_NOT_ALLOWED';
      chat.batchLimit = 1;
      if (events.length > 1 && isRefusal) return;
      const key = upload?.key ?? finished[0]?.key;
      if (events.length > 1 || !key) throw err;

      await send([headerOf(chat)]);
      chat.refusals += 1;
      if (!isRefusal && chat.refusals < MAX_REFUSALS) throw err;
      log(`the platform does not take the entry ${key.slice(0, 100)} of chat ${chat.id}, it is left out: ${code}`);
      chat.refusals = 0;
      chat.done.add(key);
      chat.upload = undefined;
      return;
    }
    chat.saved.hasHeader = true;
    chat.saved.tail = finished.at(-1)?.entryId ?? chat.saved.tail;
    for (const { key } of finished) chat.done.add(key);
    chat.upload = upload;
    chat.refusals = 0;
    chat.batchLimit = Math.min(chat.batchLimit * 2, MAX_BATCH_EVENTS);
  };

  /** One call after the other, each made from the newest snapshot, until nothing is left. */
  const write = async (chat: ChatLog): Promise<void> => {
    while (!blocked && !closing.signal.aborted) {
      const { saved, latest, told, turnId } = chat;
      if (saved.runId && (saved.deleted || chat.isOver)) {
        await endRun(chat);
        continue;
      }
      if (!saved.runId || !latest || chat.refusedIn !== undefined) return;

      const { snapshot } = latest;
      const status = statusOf(snapshot);
      const contentSync = snapshot.chat.contentSync !== false;
      const switched = told.contentSync !== undefined && told.contentSync !== contentSync;
      const batch = contentSync && !switched ? nextBatch(chat) : undefined;
      const isToldAll = !switched && told.status === status;
      if (!batch && isToldAll && chat.token) {
        if (status === 'idle' && Date.now() - saved.lastActiveAt > IDLE_RUN_MS) {
          await endRun(chat);
          continue;
        }
        return;
      }

      if (Date.now() >= chat.renewAt) {
        await openTask(chat, contentSync);
      } else if (batch && (isToldAll || chat.batchLimit > 1)) {
        await append(chat, batch);
      } else {
        await call('SetState', { token: chat.token, status, contentSync });
        chat.told = { status, contentSync };
      }
      if (batch || snapshot.activeTurnId) saved.lastActiveAt = Date.now();
      saved.turnId = turnId ?? saved.turnId;
      save();
    }
  };

  /** Says whether the rest can go on at once. */
  const recover = (chat: ChatLog, err: unknown, isFirst: boolean): boolean => {
    switch (codeOf(err)) {
    case 'TASK_CREDENTIAL_INVALID':
      chat.renewAt = 0;
      if (isFirst) return true;
      break;
    case 'CONTENT_SYNC_OFF':
      chat.told = { contentSync: false };
      if (isFirst) return true;
      break;
    // The chat was deleted there and made again. Its run is gone, the session next to it is not.
    case 'UNIQUE_VIOLATION':
    case 'RUN_CLOSED': {
      chat.isOver = true;
      const turnId = chat.latest?.snapshot.activeTurnId;
      // Not when the run ended before the platform knew of this turn.
      if (turnId && turnId === chat.saved.turnId) interrupt(chat.id);
      return true;
    }
    case 'THREAD_NOT_HERE':
      chat.refusedIn = chat.turnId ?? null;
      log(`the platform has no chat ${chat.id} on this machine, it is not synced`);
      return false;
    case 'MACHINE_REVOKED':
    case 'MACHINE_CREDENTIAL_INVALID':
      if (!blocked) log('the platform refuses this machine, no chat is synced until it is accepted again');
      blocked ??= 'machine';
      return false;
    case 'DATABASE_TOO_OLD':
      if (!blocked) log(`no chat is synced: ${(err as Error).message}`);
      blocked = 'database';
      return false;
    }
    if (closing.signal.aborted) return false;
    if (chat.failures === 0) log(`sync of chat ${chat.id} failed, it is tried again: ${(err as Error).message}`);
    const delay = backoffDelay(chat.failures, options.retryInitialMs, options.retryMaxMs);
    chat.failures += 1;
    chat.retry = setTimeout(() => {
      chat.retry = undefined;
      void work(chat);
    }, delay);
    chat.retry.unref();
    return false;
  };

  const work = (chat: ChatLog): Promise<void> => {
    if (chat.retry) return Promise.resolve();
    chat.again = true;
    chat.working ??= (async () => {
      while (chat.again && !chat.retry) {
        chat.again = false;
        for (let isFirst = true; ; isFirst = false) {
          try {
            await write(chat);
            chat.failures = 0;
            break;
          } catch (err) {
            if (!recover(chat, err, isFirst)) break;
          }
        }
      }
      chat.working = undefined;
    })();
    return chat.working;
  };

  const retryNow = (chat: ChatLog): Promise<void> => {
    clearTimeout(chat.retry);
    chat.retry = undefined;
    return work(chat);
  };

  load();
  const hourly = setInterval(() => {
    for (const chat of chats.values()) void work(chat);
  }, HOUR_MS);
  hourly.unref();

  const sync: RunLogSync = {
    async onSnapshotChanged(snapshot, workspace) {
      const { id } = snapshot.chat;
      // Threads have uuids. Chats of older versions do not.
      if (!UUID.test(id)) return;
      const chat = chats.get(id) ?? addChat(id, { done: [], lastActiveAt: Date.now() });
      chat.latest = { snapshot, workspace };
      chat.turnId = snapshot.activeTurnId ?? chat.turnId;
      if (chat.turnId && chat.turnId !== chat.refusedIn) chat.refusedIn = undefined;
      startRun(chat);
      // Not awaited: a caller that waits would keep its snapshot in memory for as long.
      void work(chat);
    },

    async onChatDeleted(chatId) {
      const chat = chats.get(chatId);
      if (!chat) return;
      chat.saved.deleted = true;
      if (!chat.saved.runId) chats.delete(chatId);
      save();
      void work(chat);
    },

    resume() {
      if (blocked === 'machine') blocked = undefined;
      for (const chat of chats.values()) void retryNow(chat);
    },

    async flush() {
      await Promise.all([...chats.values()].map(retryNow));
    },

    async close(limitMs = 5_000) {
      clearInterval(hourly);
      const limit = setTimeout(() => closing.abort(), limitMs);
      await sync.flush();
      clearTimeout(limit);
      closing.abort();
      for (const { retry } of chats.values()) clearTimeout(retry);
    },
  };
  // Runs of chats that were deleted while the platform did not answer.
  for (const chat of chats.values()) if (chat.saved.deleted) void work(chat);
  return sync;
}

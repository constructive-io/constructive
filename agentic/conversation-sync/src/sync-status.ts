export type SyncStatusEvent =
  | { kind: 'idle' }
  | { kind: 'syncing' }
  | { kind: 'offline' }
  | { kind: 'session-expired' }
  | { kind: 'error'; message: string; refusal?: unknown };

export type SyncErrorKind = 'auth' | 'offline' | 'denied' | 'server' | 'unknown';

/** Optional structural shape for GraphQL/transport errors that pre-classify themselves. */
export interface ClassifiedSyncError {
  kind?: SyncErrorKind;
  code?: string;
  httpStatus?: number;
  message?: string;
}

export type SyncErrorClassifier = (err: unknown) => SyncStatusEvent | null;

// How actionable each terminal status is, so a batch (reconcile) surfaces the one
// most worth acting on: session-expired (re-sign-in) > error > offline > settled.
const SYNC_SEVERITY: Record<SyncStatusEvent['kind'], number> = {
  idle: 0,
  syncing: 0,
  offline: 1,
  error: 2,
  'session-expired': 3,
};

export const SYNC_IDLE: SyncStatusEvent = { kind: 'idle' };

/** Folds a batch's statuses into one: the more actionable wins, the earlier on a tie. */
export function moreActionable(
  current: SyncStatusEvent,
  next: SyncStatusEvent
): SyncStatusEvent {
  return SYNC_SEVERITY[next.kind] > SYNC_SEVERITY[current.kind] ? next : current;
}

const KIND_STATUS: Record<SyncErrorKind, SyncStatusEvent['kind']> = {
  auth: 'session-expired',
  offline: 'offline',
  denied: 'error',
  server: 'error',
  unknown: 'error',
};

export function describeSyncError(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return String(err);
}

/**
 * Maps a thrown sync error to a panel-facing status. Checks optional custom
 * classifier first, then structured transport error `kind` / `httpStatus`, then
 * message patterns (auth/token rejections before offline so a 401 inside a
 * "fetch failed" message is not mis-surfaced as offline).
 */
export function classifySyncError(
  err: unknown,
  customClassifier?: SyncErrorClassifier
): SyncStatusEvent {
  if (customClassifier) {
    const custom = customClassifier(err);
    if (custom) return custom;
  }
  const message = describeSyncError(err);
  if (err && typeof err === 'object') {
    const structured = err as ClassifiedSyncError;
    if (structured.kind && Object.hasOwn(KIND_STATUS, structured.kind)) {
      const statusKind = KIND_STATUS[structured.kind];
      return statusKind === 'error' ? { kind: 'error', message } : { kind: statusKind };
    }
    const httpStatus = structured.httpStatus ?? (structured as { status?: number }).status;
    if (httpStatus === 401 || httpStatus === 403) {
      return { kind: 'session-expired' };
    }
  }
  const msg = message.toLowerCase();
  if (/\b401\b|\b403\b|not_authenticated|unauthorized|forbidden|invalid token|jwt/.test(msg)) {
    return { kind: 'session-expired' };
  }
  if (
    /econnrefused|enotfound|eai_again|getaddrinfo|fetch failed|network|socket hang up|timeout/.test(
      msg
    )
  ) {
    return { kind: 'offline' };
  }
  return { kind: 'error', message };
}

const DUPLICATE_KEY_RE = /duplicate key value violates unique constraint|unique constraint/i;

export function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const structured = err as ClassifiedSyncError;
  if (structured.code === '23505') return true;
  return DUPLICATE_KEY_RE.test(describeSyncError(err));
}

export function isPermanentRejectionError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const status =
      (err as ClassifiedSyncError).httpStatus ?? (err as { status?: number }).status;
    if (status === 400 || status === 413) return true;
  }
  return err instanceof Error && /^HTTP (400|413)\b/.test(err.message);
}

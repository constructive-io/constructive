export const THREAD_STATUSES = ['waiting', 'working', 'failed', 'idle'] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export const THREAD_STATUS_REASONS = {
  waiting: ['approval', 'question', 'review', 'auth'],
  failed: ['error', 'budget'],
  idle: ['finished', 'stopped'],
} as const;

export interface StatusDetails {
  statusReason?: string | null;
  statusNote?: string | null;
  statusChangedAt?: string | null;
}

export type ThreadSignal = 'waiting' | 'working' | 'failed' | 'done' | 'idle';

export function threadSignal(
  thread: StatusDetails & { status?: string | null },
  seenAt?: string | Date | null,
): ThreadSignal {
  const { status, statusReason, statusChangedAt } = thread;
  if (status === 'waiting' || status === 'working' || status === 'failed') return status;
  if (status !== 'idle' || statusReason === 'stopped' || !statusChangedAt) return 'idle';
  const changed = Date.parse(statusChangedAt);
  const seen = seenAt instanceof Date ? seenAt.getTime() : seenAt ? Date.parse(seenAt) : -Infinity;
  return changed > seen ? 'done' : 'idle';
}

export function needsYou(signal: ThreadSignal): boolean {
  return signal === 'waiting' || signal === 'failed' || signal === 'done';
}

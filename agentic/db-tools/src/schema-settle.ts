import { setTimeout as delay } from 'node:timers/promises';

export type WaitForSchemaOptions = {
  signal?: AbortSignal;
  deadlineMs?: number;
  pollMs?: number;
  onWaiting?: (missing: readonly string[]) => void;
};

/** Poll a schema read until its pending changes are visible, returning the last read on timeout. */
export async function waitForSchema<T>(
  read: (signal?: AbortSignal) => Promise<T>,
  pending: (snapshot: T) => readonly string[],
  { signal, deadlineMs = 120_000, pollMs = 2_000, onWaiting }: WaitForSchemaOptions = {},
): Promise<{ snapshot: T; missing: readonly string[] }> {
  const deadline = Date.now() + deadlineMs;
  for (;;) {
    signal?.throwIfAborted();
    const snapshot = await read(signal);
    signal?.throwIfAborted();
    const missing = pending(snapshot);
    const remaining = deadline - Date.now();
    if (!missing.length || remaining <= 0) return { snapshot, missing };
    onWaiting?.(missing);
    try {
      await delay(Math.min(remaining, pollMs), undefined, { signal });
    } catch (error) {
      signal?.throwIfAborted();
      throw error;
    }
  }
}

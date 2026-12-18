/**
 * Runs one call at a time. A call during a run waits for it and then runs once
 * more, so its caller still sees fresh state. Calls that pile up share that run.
 */
export function coalesceRuns(run: () => Promise<void>): () => Promise<void> {
  let current: Promise<void> | null = null;
  let next: Promise<void> | null = null;

  const start = (): Promise<void> => {
    const pending = run().finally(() => {
      if (current === pending) current = null;
    });
    current = pending;
    return pending;
  };

  return () => {
    if (next) return next;
    if (!current) return start();
    next = current
      .catch(() => {})
      .then(() => {
        next = null;
        return start();
      });
    return next;
  };
}

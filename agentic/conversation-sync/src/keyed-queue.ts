/**
 * Runs tasks one at a time per key, in call order. A task starts after the
 * previous one for its key settles; a failed task does not stop the next.
 */
export class KeyedQueue {
  private tails = new Map<string, Promise<void>>();

  run(key: string, task: () => Promise<void>): Promise<void> {
    const next = (this.tails.get(key) ?? Promise.resolve()).then(task).catch(() => {});
    this.tails.set(key, next);
    void next.finally(() => {
      if (this.tails.get(key) === next) this.tails.delete(key);
    });
    return next;
  }

  idle(key: string): Promise<void> | undefined {
    return this.tails.get(key);
  }
}

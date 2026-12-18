/** Tracks admitted work independently of how it is scheduled. */
export class SyncWork {
  closed = false;
  private readonly pending = new Set<Promise<unknown>>();

  run<T>(job: () => Promise<T>): Promise<T> {
    let resolve!: (result: PromiseLike<T>) => void;
    let reject!: (error: unknown) => void;
    const pending = new Promise<T>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    this.track(pending);
    try {
      resolve(job());
    } catch (error) {
      reject(error);
    }
    return pending;
  }

  track<T>(pending: Promise<T>): Promise<T> {
    if (!this.pending.has(pending)) {
      this.pending.add(pending);
      const remove = () => { this.pending.delete(pending); };
      void pending.then(remove, remove);
    }
    return pending;
  }

  idle(): Promise<void> {
    return new Promise((resolve) => this.afterActive(resolve));
  }

  afterActive(onSettled: () => void): void {
    let remaining = this.pending.size;
    if (remaining === 0) {
      onSettled();
      return;
    }
    const finish = () => {
      if (--remaining === 0) onSettled();
    };
    for (const pending of this.pending) void pending.then(finish, finish);
  }
}

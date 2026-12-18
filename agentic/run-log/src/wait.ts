type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;
type WaitForChange = (signal?: AbortSignal) => Promise<void>;

const defaultSleep: Sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener('abort', finish, { once: true });
  });

/** Wait for the poll delay or an optional push, cancelling the other wait. */
export async function waitForRunChange(
  ms: number,
  signal?: AbortSignal,
  waitForChange?: WaitForChange,
  sleep: Sleep = defaultSleep
): Promise<void> {
  if (signal?.aborted) return;
  if (!waitForChange) return sleep(ms, signal);

  const controller = new AbortController();
  let finishAbort!: () => void;
  const aborted = new Promise<void>((resolve) => {
    finishAbort = resolve;
  });
  const abort = () => {
    finishAbort();
    controller.abort(signal?.reason);
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const push = async () => waitForChange(controller.signal);
    const poll = async () => sleep(ms, controller.signal);
    await Promise.race([aborted, push(), poll()]);
  } finally {
    signal?.removeEventListener('abort', abort);
    controller.abort();
  }
}

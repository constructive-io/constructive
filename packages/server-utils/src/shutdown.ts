import { Logger } from '@pgpmjs/logger';
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'http';
import type { Duplex } from 'stream';

const log = new Logger('shutdown');

/** Signals that stop a server process: SIGTERM from Kubernetes and Docker, SIGINT from Ctrl-C. */
export const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;
export type ShutdownSignal = (typeof SHUTDOWN_SIGNALS)[number];

/** How long force-closed connections may take to report closed. */
const FORCED_CLOSE_WAIT_MS = 1000;

// setTimeout fires at once for longer delays, so a larger value would not wait.
const MAX_TIMER_MS = 2_147_483_647;

export interface ShutdownTimings {
  /**
   * How long the server keeps serving after SIGTERM before it refuses new
   * connections, so that load balancers stop routing to it first.
   */
  delayMs: number;
  /** How long in-flight requests may run once new connections are refused. */
  graceMs: number;
}

export interface DrainResult {
  /** Requests still running when the grace period ended; their connections were destroyed. */
  abandoned: number;
}

/**
 * Lets an HTTP server finish the requests it has accepted while refusing new
 * work. `server.close()` alone only stops new connections: an open keep-alive
 * connection keeps carrying new requests, so a proxy holding pooled
 * connections would keep the server open until the process is killed.
 */
export class RequestDrain {
  private draining = false;
  private drainPromise: Promise<DrainResult> | null = null;
  private readonly active = new Set<ServerResponse>();

  /**
   * @param upgraded - sockets taken over by WebSocket upgrades; the HTTP
   * server no longer tracks them, so the drain closes them itself.
   */
  constructor(
    private readonly httpServer: HttpServer,
    private readonly upgraded: ReadonlySet<Duplex> = new Set()
  ) {
    // Ahead of Express, so the header is in place before any route responds.
    httpServer.prependListener('request', (_req: IncomingMessage, res: ServerResponse) => {
      if (this.draining) res.setHeader('Connection', 'close');
      this.active.add(res);
      res.once('close', () => {
        this.active.delete(res);
        // A response whose headers went out before the drain cannot carry
        // `Connection: close`; its connection becomes idle once it ends.
        if (this.draining) setImmediate(() => this.httpServer.closeIdleConnections());
      });
    });
  }

  get isDraining(): boolean {
    return this.draining;
  }

  /** Responses not yet finished or aborted. */
  get inFlight(): number {
    return this.active.size;
  }

  /** The drain in progress or finished, so other teardown can wait for it; null before `drain()`. */
  get drained(): Promise<DrainResult> | null {
    return this.drainPromise;
  }

  /**
   * Stop accepting connections, close idle keep-alive connections and
   * WebSockets, and let in-flight requests finish within `graceMs`. Each of
   * those responses closes its connection. Whatever is still open after
   * `graceMs` is destroyed. Later calls return the first drain.
   */
  drain(graceMs: number): Promise<DrainResult> {
    if (!this.drainPromise) this.drainPromise = this.run(graceMs);
    return this.drainPromise;
  }

  private async run(graceMs: number): Promise<DrainResult> {
    this.draining = true;
    for (const res of this.active) {
      if (!res.headersSent) res.setHeader('Connection', 'close');
    }
    for (const socket of this.upgraded) socket.destroy();

    // The callback also runs (with an error) when the server is not listening.
    const closed = new Promise<void>(resolve => this.httpServer.close(() => resolve()));
    this.httpServer.closeIdleConnections();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = await Promise.race([
      closed.then(() => false),
      new Promise<boolean>(resolve => {
        timer = setTimeout(() => resolve(true), graceMs);
      })
    ]);
    clearTimeout(timer);
    if (!timedOut) return { abandoned: 0 };

    const abandoned = this.active.size;
    this.httpServer.closeAllConnections();
    for (const socket of this.upgraded) socket.destroy();
    await Promise.race([
      closed,
      new Promise<void>(resolve => setTimeout(resolve, FORCED_CLOSE_WAIT_MS).unref())
    ]);
    return { abandoned };
  }
}

/** Refuse a WebSocket upgrade that arrives while the server drains. */
export const refuseUpgrade = (socket: Duplex): void => {
  socket.end(
    'HTTP/1.1 503 Service Unavailable\r\n' +
      'Connection: close\r\n' +
      'Retry-After: 1\r\n' +
      'Content-Length: 0\r\n\r\n'
  );
};

export interface ShutdownTarget {
  shutdown(timings: ShutdownTimings): Promise<void>;
}

export interface SignalSource {
  on(event: ShutdownSignal, listener: () => void): unknown;
  removeListener(event: ShutdownSignal, listener: () => void): unknown;
}

export interface StopOnSignalsOptions {
  timings: ShutdownTimings;
  /** Time allowed after delay + grace for releasing resources before the process exits 1. */
  cleanupMs: number;
  /** Defaults to `process`. */
  signals?: SignalSource;
  /** Defaults to `process.exit`. */
  exit?: (code: number) => void;
}

const assertTiming = (value: number, label: string): void => {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_TIMER_MS) {
    throw new Error(`${label} must be an integer from 0 to ${MAX_TIMER_MS}`);
  }
};

/**
 * Stop a server when SIGTERM or SIGINT arrives, then exit.
 *
 * SIGTERM keeps serving for `delayMs` first; SIGINT skips the delay. The
 * process exits 0 once `target.shutdown()` resolves, and 1 when it rejects,
 * when it takes longer than delay + grace + cleanup, or when a second signal
 * arrives. Timings the deadline could not honour throw here, before any
 * signal. Returns a function that removes the handlers.
 *
 * The shutdown owns process exit, so install it once per process.
 */
export const stopOnSignals = (
  target: ShutdownTarget,
  {
    timings,
    cleanupMs,
    signals = process,
    exit = (code: number) => process.exit(code)
  }: StopOnSignalsOptions
): (() => void) => {
  assertTiming(timings.delayMs, 'shutdown delayMs');
  assertTiming(timings.graceMs, 'shutdown graceMs');
  assertTiming(cleanupMs, 'shutdown cleanupMs');
  if (timings.delayMs + timings.graceMs + cleanupMs > MAX_TIMER_MS) {
    throw new Error(`shutdown delayMs + graceMs + cleanupMs must be at most ${MAX_TIMER_MS}`);
  }
  let stopping = false;

  const onSignal = (signal: ShutdownSignal): void => {
    if (stopping) {
      log.warn(`Received ${signal} again; exiting without waiting for the shutdown`);
      exit(1);
      return;
    }
    stopping = true;
    const delayMs = signal === 'SIGTERM' ? timings.delayMs : 0;
    const limitMs = delayMs + timings.graceMs + cleanupMs;
    log.info(
      `Received ${signal}; serving for ${delayMs} ms, then refusing new connections ` +
        `and waiting up to ${timings.graceMs} ms for in-flight requests`
    );
    const deadline = setTimeout(() => {
      log.error(`Shutdown did not finish within ${limitMs} ms; exiting`);
      exit(1);
    }, limitMs);
    target.shutdown({ delayMs, graceMs: timings.graceMs }).then(
      () => {
        clearTimeout(deadline);
        log.info('Shutdown complete');
        exit(0);
      },
      error => {
        clearTimeout(deadline);
        log.error('Shutdown failed', error);
        exit(1);
      }
    );
  };

  const listeners = SHUTDOWN_SIGNALS.map(signal => {
    const listener = () => onSignal(signal);
    signals.on(signal, listener);
    return { signal, listener };
  });
  return () => {
    for (const { signal, listener } of listeners) signals.removeListener(signal, listener);
  };
};

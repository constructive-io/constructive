import { normalizeServerShutdown } from '@constructive-io/graphql-env';
import type { ServerShutdownOptions } from '@constructive-io/graphql-types';
import { SERVER_SHUTDOWN_CLEANUP_MS, serverShutdownDefaults } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'http';
import { disableCloseOnSignal } from 'pg-cache';
import type { Duplex } from 'stream';

const log = new Logger('server');

/** Signals that stop the server: SIGTERM from Kubernetes and Docker, SIGINT from Ctrl-C. */
export const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;
export type ShutdownSignal = (typeof SHUTDOWN_SIGNALS)[number];

/** How long force-closed connections may take to report closed. */
const FORCED_CLOSE_WAIT_MS = 1000;

/**
 * `delayMs`: how long the server keeps serving after SIGTERM, so that load
 * balancers stop routing to it first. `graceMs`: how long in-flight requests
 * may run once new connections are refused.
 */
export type ShutdownTimings = Required<ServerShutdownOptions>;

/**
 * Complete the configured `server.shutdown` (from `getEnvOptions()`, which
 * reads `GRAPHQL_SHUTDOWN_DELAY_MS` and `GRAPHQL_SHUTDOWN_GRACE_MS`) with the
 * defaults, and reject timings the shutdown deadline could not honour.
 */
export const resolveShutdownTimings = (shutdown?: ServerShutdownOptions): ShutdownTimings => ({
  ...serverShutdownDefaults,
  ...normalizeServerShutdown(shutdown)
});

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
  private readonly active = new Set<ServerResponse>();

  /**
   * @param upgraded - sockets taken over by WebSocket upgrades; the HTTP
   * server no longer tracks them, so the drain closes them itself.
   */
  constructor(
    private readonly httpServer: HttpServer,
    private readonly upgraded: ReadonlySet<Duplex>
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

  /**
   * Stop accepting connections, close idle keep-alive connections and
   * WebSockets, and let in-flight requests finish within `graceMs`. Each of
   * those responses closes its connection. Whatever is still open after
   * `graceMs` is destroyed.
   */
  async drain(graceMs: number): Promise<DrainResult> {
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
  /** Missing values take the defaults; invalid ones throw here, before any signal. */
  timings?: ServerShutdownOptions;
  /** Defaults to `process`. */
  signals?: SignalSource;
  /** Defaults to `process.exit`. */
  exit?: (code: number) => void;
}

/**
 * Stop the server when SIGTERM or SIGINT arrives, then exit.
 *
 * SIGTERM keeps serving for `delayMs` first; SIGINT skips the delay. The
 * process exits 0 once the server has drained and released its resources, and
 * 1 when that fails, when it takes longer than delay + grace + cleanup, or
 * when a second signal arrives. Returns a function that removes the handlers.
 *
 * On the real process it also stops pg-cache from ending every pool on
 * SIGTERM, which would fail requests during the delay and the drain; the
 * shutdown closes the pools itself once they are idle. It ends with the
 * process-wide caches and pools, so install it for the only server in a
 * process, as `GraphQLServer()` does. Removing the handlers does not give
 * pg-cache its own SIGTERM handling back; the caller then closes the pools.
 */
export const stopOnSignals = (
  server: ShutdownTarget,
  { signals = process, exit = (code: number) => process.exit(code), ...opts }: StopOnSignalsOptions = {}
): (() => void) => {
  const timings = resolveShutdownTimings(opts.timings);
  if (signals === process) disableCloseOnSignal();
  let stopping = false;

  const onSignal = (signal: ShutdownSignal): void => {
    if (stopping) {
      log.warn(`Received ${signal} again; exiting without waiting for the shutdown`);
      exit(1);
      return;
    }
    stopping = true;
    const delayMs = signal === 'SIGTERM' ? timings.delayMs : 0;
    const limitMs = delayMs + timings.graceMs + SERVER_SHUTDOWN_CLEANUP_MS;
    log.info(
      `Received ${signal}; serving for ${delayMs} ms, then refusing new connections ` +
        `and waiting up to ${timings.graceMs} ms for in-flight requests`
    );
    const deadline = setTimeout(() => {
      log.error(`Shutdown did not finish within ${limitMs} ms; exiting`);
      exit(1);
    }, limitMs);
    server.shutdown({ delayMs, graceMs: timings.graceMs }).then(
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

import { normalizeServerShutdown } from '@constructive-io/graphql-env';
import type { ServerShutdownOptions } from '@constructive-io/graphql-types';
import { SERVER_SHUTDOWN_CLEANUP_MS, serverShutdownDefaults } from '@constructive-io/graphql-types';
import type { ShutdownTarget, ShutdownTimings, SignalSource } from '@pgpmjs/server-utils';
import { stopOnSignals as stopProcessOnSignals } from '@pgpmjs/server-utils';
import { disableCloseOnSignal } from 'pg-cache';

export type { ShutdownTimings };

/**
 * Complete the configured `server.shutdown` (from `getEnvOptions()`, which
 * reads `GRAPHQL_SHUTDOWN_DELAY_MS` and `GRAPHQL_SHUTDOWN_GRACE_MS`) with the
 * defaults, and reject timings the shutdown deadline could not honour.
 */
export const resolveShutdownTimings = (shutdown?: ServerShutdownOptions): ShutdownTimings => ({
  ...serverShutdownDefaults,
  ...normalizeServerShutdown(shutdown)
});

export interface StopOnSignalsOptions {
  /** Missing values take the defaults; invalid ones throw here, before any signal. */
  timings?: ServerShutdownOptions;
  /** Defaults to `process`. */
  signals?: SignalSource;
  /** Defaults to `process.exit`. */
  exit?: (code: number) => void;
}

/**
 * Stop a GraphQL server process on SIGTERM or SIGINT, then exit: server-utils'
 * `stopOnSignals` with the `server.shutdown` timings and 5 s for cleanup.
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
  { timings, signals = process, exit }: StopOnSignalsOptions = {}
): (() => void) => {
  const resolved = resolveShutdownTimings(timings);
  if (signals === process) disableCloseOnSignal();
  return stopProcessOnSignals(server, {
    timings: resolved,
    cleanupMs: SERVER_SHUTDOWN_CLEANUP_MS,
    signals,
    exit
  });
};

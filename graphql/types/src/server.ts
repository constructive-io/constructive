import type { ServerOptions } from '@pgpmjs/types';

/**
 * How the GraphQL server stops on SIGTERM: it keeps serving for `delayMs`
 * while load balancers may still route to it, then refuses new connections
 * and gives in-flight requests up to `graceMs` before it releases its pools
 * and exits.
 */
export interface ServerShutdownOptions {
  /** After SIGTERM, how long the server keeps serving, in milliseconds. SIGINT skips it. */
  delayMs?: number;
  /** How long in-flight requests may run once new connections are refused, in milliseconds. */
  graceMs?: number;
}

/**
 * Default shutdown timings. With `SERVER_SHUTDOWN_CLEANUP_MS` they add up to
 * 25 seconds, inside Kubernetes' default 30-second termination grace period.
 */
export const serverShutdownDefaults: Readonly<Required<ServerShutdownOptions>> = Object.freeze({
  delayMs: 5000,
  graceMs: 15000
});

/** Time allowed for releasing the schema listener, handlers and pools once requests have drained. */
export const SERVER_SHUTDOWN_CLEANUP_MS = 5000;

/** How the GraphQL server looks after open WebSockets. */
export interface ServerWebSocketOptions {
  /**
   * How often the credentials of an open socket are checked again, in
   * milliseconds, once a subscription on it has authenticated. A socket whose
   * credentials are no longer accepted (an expired or revoked session, a
   * suspended database) is closed with 4403.
   */
  credentialRecheckMs?: number;
}

/** Default WebSocket settings: credentials are checked again every minute. */
export const serverWebSocketDefaults: Readonly<Required<ServerWebSocketOptions>> = Object.freeze({
  credentialRecheckMs: 60_000
});

/** HTTP server options, plus how the GraphQL server shuts down and treats WebSockets. */
export interface ConstructiveServerOptions extends ServerOptions {
  shutdown?: ServerShutdownOptions;
  websockets?: ServerWebSocketOptions;
}

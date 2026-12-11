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

/** How the GraphQL server treats HTTP connections. */
export interface ServerHttpOptions {
  /**
   * How long an idle keep-alive connection stays open after its last response,
   * in milliseconds; 0 never closes one. It must be longer than the time a
   * proxy in front of the server keeps idle connections to it. A proxy does
   * not retry a POST on a connection the server closed under it, and answers
   * 502 instead.
   */
  keepAliveTimeoutMs?: number;
}

/**
 * Default HTTP settings: idle connections outlast the proxies that usually
 * pool them (Traefik 90 s, AWS ALB and nginx 60 s), so the proxy closes first.
 * Node's own default, 5 s, is shorter than all of them.
 */
export const serverHttpDefaults: Readonly<Required<ServerHttpOptions>> = Object.freeze({
  keepAliveTimeoutMs: 95_000
});

/** HTTP server options, plus how the GraphQL server treats connections, shuts down and treats WebSockets. */
export interface ConstructiveServerOptions extends ServerOptions {
  http?: ServerHttpOptions;
  shutdown?: ServerShutdownOptions;
  websockets?: ServerWebSocketOptions;
}

import type pg from 'pg';

type QueryCallback = (err: Error | null, result?: unknown) => void;

/**
 * Bound how long each query on `client` may wait for PostgreSQL.
 *
 * A live server ends a slow statement itself (statement_timeout), and the
 * connection stays usable. A connection that went silent cannot: its server
 * vanished without closing it, the network path drops its packets, or the
 * server stopped answering. node-postgres then waits for an answer that never
 * comes. The wait is forever when the query was already acknowledged, and
 * about 15 minutes of TCP retransmission otherwise, and every caller that
 * later checks the client out of the pool waits behind it.
 *
 * node-postgres' own `query_timeout` is not enough: it fails the query but
 * keeps the connection, so the caller's next query on it (a ROLLBACK, or the
 * next request once the client is back in the pool) queues behind the
 * unanswered one. When this deadline passes, the socket is destroyed instead,
 * as pg-pool does when connecting takes too long: the unanswered query and
 * every query queued behind it fail at once, and the pool discards the client
 * when it is released.
 *
 * Submittable queries (cursors, streams, COPY) are left alone: they can
 * legitimately wait on whoever consumes them.
 */
export const applyQueryDeadline = (
  client: pg.ClientBase,
  timeoutMillis: number,
  onTimeout?: (error: Error) => void
): void => {
  if (!Number.isFinite(timeoutMillis) || timeoutMillis <= 0) return;

  const query = client.query as (...args: unknown[]) => unknown;
  const expire = (): void => {
    const error = Object.assign(
      new Error(
        `Query read timeout: PostgreSQL did not answer within ${timeoutMillis} ms; the connection was closed`
      ),
      // The same code a dead socket reports when TCP gives up on it.
      { code: 'ETIMEDOUT' }
    );
    onTimeout?.(error);
    (client as unknown as { connection: { stream: { destroy(error?: Error): void } } })
      .connection.stream.destroy(error);
  };

  function boundedQuery(this: pg.ClientBase, config: unknown, values?: unknown, callback?: unknown): unknown {
    if (config == null || typeof (config as { submit?: unknown }).submit === 'function') {
      return query.call(this, config, values, callback);
    }
    const timer = setTimeout(expire, timeoutMillis);
    // The open socket keeps the process alive while a query is pending; the
    // timer alone must not (a client may be unref()ed).
    timer.unref();
    const settle = (): void => clearTimeout(timer);
    const settling = (cb: QueryCallback): QueryCallback => (err, result) => {
      settle();
      cb(err, result);
    };

    if (typeof values === 'function') {
      return query.call(this, config, settling(values as QueryCallback));
    }
    if (typeof callback === 'function') {
      return query.call(this, config, values, settling(callback as QueryCallback));
    }
    const ownCallback = (config as { callback?: unknown }).callback;
    if (typeof ownCallback === 'function') {
      return query.call(this, { ...(config as object), callback: settling(ownCallback as QueryCallback) }, values);
    }
    const result = query.call(this, config, values);
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<unknown>).then(settle, settle);
    } else {
      // No way to observe completion: never risk closing a healthy connection.
      settle();
    }
    return result;
  }

  client.query = boundedQuery as typeof client.query;
};

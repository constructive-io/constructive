import type { ConstructiveOptions } from '@constructive-io/graphql-types';

/**
 * PostGraphile's adaptor (@dataplan/pg) turns JIT optimisation off with a
 * session-level `SET jit_optimize_above_cost = -1`, once per connection: JIT
 * can make its large queries many times slower. A session reset would undo
 * that SET for good, so the server starts its connections with the setting
 * instead, which the reset returns to. DATAPLAN_PG_DONT_DISABLE_JIT=1 keeps
 * JIT on, as it does for the adaptor.
 */
const jitSessionSettings = (): Record<string, string> =>
  process.env.DATAPLAN_PG_DONT_DISABLE_JIT === '1' ? {} : { jit_optimize_above_cost: '-1' };

/**
 * The server's options, with its database pool resetting every connection it
 * takes back (pg-cache `resetSessionOnRelease`).
 *
 * One pool serves the requests of every user and tenant. Each request's role
 * and claims are transaction-local, but a role or setting made at session
 * level (`SET`, `set_config(..., false)`) would stay on the connection and be
 * read by the next request that does not set that key itself: an anonymous
 * request sets no `jwt.claims.user_id`, and a token without a session sets no
 * `jwt.claims.session_id`. A caller can still turn the reset off explicitly.
 */
export const withSessionReset = (opts: ConstructiveOptions): ConstructiveOptions => ({
  ...opts,
  pg: {
    ...opts.pg,
    pool: {
      ...opts.pg?.pool,
      resetSessionOnRelease: opts.pg?.pool?.resetSessionOnRelease ?? true,
      sessionSettings: { ...jitSessionSettings(), ...opts.pg?.pool?.sessionSettings }
    }
  }
});

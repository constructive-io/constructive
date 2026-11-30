import { PROTECTION_BOUNDS } from '@constructive-io/express-context';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';

import { DEFAULT_QUERY_TIMEOUT_MS, withQueryDeadline } from '../query-deadline';
import { Server } from '../server';

const ENV = 'PG_POOL_QUERY_TIMEOUT_MS';

describe('server query deadline', () => {
  const saved = process.env[ENV];
  afterEach(() => {
    if (saved === undefined) delete process.env[ENV];
    else process.env[ENV] = saved;
  });

  it('never cuts a statement PostgreSQL would still allow', () => {
    // A live database ends any request statement at its statement_timeout,
    // at most the platform ceiling; the deadline only catches silent ones.
    expect(DEFAULT_QUERY_TIMEOUT_MS).toBeGreaterThan(PROTECTION_BOUNDS.statementTimeoutMs.max);
  });

  it('bounds the pool by default and keeps the rest of its settings', () => {
    delete process.env[ENV];
    const opts = withQueryDeadline({ pg: { database: 'app', pool: { max: 7 } } });

    expect(opts.pg).toEqual({ database: 'app', pool: { max: 7, queryTimeoutMillis: DEFAULT_QUERY_TIMEOUT_MS } });
  });

  it('takes PG_POOL_QUERY_TIMEOUT_MS, where 0 turns the deadline off', () => {
    process.env[ENV] = '20000';
    expect(withQueryDeadline({}).pg?.pool?.queryTimeoutMillis).toBe(20000);
    process.env[ENV] = '0';
    expect(withQueryDeadline({}).pg?.pool?.queryTimeoutMillis).toBe(0);
  });

  it('prefers a deadline the caller configured', () => {
    process.env[ENV] = '20000';
    expect(withQueryDeadline({ pg: { pool: { queryTimeoutMillis: 1500 } } }).pg?.pool?.queryTimeoutMillis).toBe(1500);
  });

  it('applies it to the options every server pool is created from', async () => {
    delete process.env[ENV];
    // No database needed: constructing the server opens its pool lazily and
    // connects nothing.
    const server = new Server({ pg: { database: 'query_deadline_test' } });
    try {
      const { opts } = server as unknown as { opts: ConstructiveOptions };
      expect(opts.pg?.pool?.queryTimeoutMillis).toBe(DEFAULT_QUERY_TIMEOUT_MS);
    } finally {
      // Also ends the pool the constructor opened (for the refusal recorder).
      await server.close({ closeCaches: true });
    }
  });
});

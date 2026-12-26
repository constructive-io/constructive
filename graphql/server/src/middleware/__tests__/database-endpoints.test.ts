import type { Pool } from 'pg';

import { invalidateApiSettings } from '../api';
import { invalidateDatabaseEndpoints, readDatabaseEndpoints } from '../database-endpoints';

const sql = 'SELECT name, url, kind, tags FROM function_resolution.database_endpoints($1)';
const storage = { name: 'storage', url: 'https://storage.example.com:8443/graphql', kind: 'graphql', tags: ['module:storage'] };

afterEach(() => {
  invalidateDatabaseEndpoints();
  jest.useRealTimers();
});

it('selects and caches the endpoint projection for the given pool and database', async () => {
  const query = jest.fn().mockResolvedValueOnce({ rows: [{ ...storage, internalId: 'do not expose' }] })
    .mockResolvedValue({ rows: [] });
  const pool = { query } as Pick<Pool, 'query'>;
  const otherPool = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  await expect(readDatabaseEndpoints(pool, 'db-a')).resolves.toEqual([storage]);
  await expect(readDatabaseEndpoints(pool, 'db-a')).resolves.toEqual([storage]);
  await expect(readDatabaseEndpoints(pool, 'db-b')).resolves.toEqual([]);
  await expect(readDatabaseEndpoints(otherPool, 'db-a')).resolves.toEqual([]);
  expect(query.mock.calls).toEqual([[sql, ['db-a']], [sql, ['db-b']]]);
  expect(otherPool.query).toHaveBeenCalledWith(sql, ['db-a']);
});

it('expires cached results within five seconds', async () => {
  jest.useFakeTimers();
  let isolatedRead: typeof readDatabaseEndpoints;
  jest.isolateModules(() => {
    isolatedRead = (require('../database-endpoints') as typeof import('../database-endpoints')).readDatabaseEndpoints;
  });
  const query = jest.fn().mockResolvedValue({ rows: [] });
  const pool = { query };
  jest.advanceTimersByTime(1);
  await isolatedRead(pool, 'db-a');
  jest.advanceTimersByTime(2000);
  await isolatedRead(pool, 'db-a');
  expect(query).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(3001);
  await isolatedRead(pool, 'db-a');
  expect(query).toHaveBeenCalledTimes(2);
});

it('invalidates by database without refilling from an older in-flight read', async () => {
  let completeOldRead: (result: { rows: typeof storage[] }) => void;
  const query = jest.fn().mockReturnValueOnce(new Promise((resolve) => { completeOldRead = resolve; }))
    .mockResolvedValue({ rows: [] });
  const pool = { query };
  const oldRead = readDatabaseEndpoints(pool, 'db-a');
  await readDatabaseEndpoints(pool, 'db-b');
  invalidateApiSettings('db-a');
  await expect(readDatabaseEndpoints(pool, 'db-a')).resolves.toEqual([]);
  completeOldRead({ rows: [storage] });
  await expect(oldRead).resolves.toEqual([storage]);
  await expect(readDatabaseEndpoints(pool, 'db-a')).resolves.toEqual([]);
  await expect(readDatabaseEndpoints(pool, 'db-b')).resolves.toEqual([]);
  expect(query.mock.calls).toEqual([[sql, ['db-a']], [sql, ['db-b']], [sql, ['db-a']]]);
});

it('propagates a routing error without caching it', async () => {
  const query = jest.fn().mockRejectedValueOnce(new Error('routing database unavailable'))
    .mockResolvedValue({ rows: [storage] });
  const pool = { query };
  await expect(readDatabaseEndpoints(pool, 'db-a')).rejects.toThrow('routing database unavailable');
  await expect(readDatabaseEndpoints(pool, 'db-a')).resolves.toEqual([storage]);
});

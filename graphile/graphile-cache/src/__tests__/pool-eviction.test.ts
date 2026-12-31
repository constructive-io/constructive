import { pgCache } from 'pg-cache';

import { graphileCache, type GraphileCacheEntry } from '../graphile-cache';

const entry = (cacheKey: string, database?: string) => ({
  cacheKey,
  database,
  createdAt: Date.now(),
  heapBytes: 1024 * 1024,
  pgl: { release: async () => {} },
  serv: {},
  handler: {},
  httpServer: { listening: false }
}) as unknown as GraphileCacheEntry;

afterEach(() => graphileCache.clear());

it('evicts only the entries of the disposed pool’s database', () => {
  graphileCache.set('app.public', entry('app.public', 'app'));
  graphileCache.set('app2.public', entry('app2.public', 'app2'));
  graphileCache.set('api.example.com', entry('api.example.com', 'app'));
  pgCache.set('pool', { ended: true, end: async () => {} } as never, 'app');

  pgCache.delete('app');

  expect([...graphileCache.keys()]).toEqual(['app2.public']);
});

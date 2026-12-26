import { LRUCache } from 'lru-cache';
import type { Pool } from 'pg';

interface DatabaseEndpoint {
  name: string;
  url: string;
  kind: string;
  tags: string[];
}

type RoutingPool = Pick<Pool, 'query'>;

const endpoints = new LRUCache<string, { pool: RoutingPool; result: Promise<DatabaseEndpoint[]> }>({
  max: 1000,
  ttl: 5000
});

export function invalidateDatabaseEndpoints(databaseId?: string): void {
  if (databaseId === undefined) endpoints.clear();
  else endpoints.delete(databaseId);
}

export function readDatabaseEndpoints(pool: RoutingPool, databaseId: string): Promise<DatabaseEndpoint[]> {
  const cached = endpoints.get(databaseId);
  if (cached?.pool === pool) return cached.result;

  const result = pool.query<DatabaseEndpoint>(
    'SELECT name, url, kind, tags FROM function_resolution.database_endpoints($1)',
    [databaseId]
  ).then(({ rows }) => rows.map(({ name, url, kind, tags }) => ({ name, url, kind, tags })))
    .catch((error: unknown) => {
      if (endpoints.peek(databaseId)?.result === result) endpoints.delete(databaseId);
      throw error;
    });
  endpoints.set(databaseId, { pool, result });
  return result;
}

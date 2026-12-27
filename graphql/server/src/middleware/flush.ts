import { ConstructiveOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { svcCache } from '@pgpmjs/server-utils';
import { graphileCache } from 'graphile-cache';
import { clearStorageModuleCache } from 'graphile-presigned-url-plugin';

import { invalidateApiSettings } from './api';
import {
  currentGenerationSequence,
  evictAllServiceKeys,
  evictServiceKey,
  generationOf
} from './cache-generation';
import { activeRoutingPool } from './routing';

const log = new Logger('flush');

// NOTIFY is not replayed after a disconnect. Re-subscribing must invalidate
// every service, including hosts deleted while the listener was unavailable.
export const flushAllServices = (): void => {
  clearStorageModuleCache();
  invalidateApiSettings();
  evictAllServiceKeys();
};

export const flushService = async (
  opts: ConstructiveOptions,
  databaseId: string
): Promise<void> => {
  // Do this before the routing lookup: an empty/removed domain must not leave
  // module discovery alive after its schema has changed. The settings go
  // before the hosts too, so a host rebuilt after its eviction reads them
  // again instead of taking the loaders' cached copy.
  clearStorageModuleCache(databaseId);
  invalidateApiSettings(databaseId);
  const pgPool = activeRoutingPool(opts);
  log.info('flushing db ' + databaseId);

  // Snapshot the eviction sequence before our synchronous pass. Every key we
  // evict below — or that a newer flush/reconnect evicts while api_hostnames
  // is in flight — advances past `flushSeq`, so the post-query loop only
  // evicts hostnames that were not yet invalidated for this flush (e.g. cold
  // keys with pre-commit lookups in flight), never double-evicting a key or
  // clobbering a post-commit rebuild started during the SQL await.
  const flushSeq = currentGenerationSequence();

  const api = new RegExp(`^api:${databaseId}:.*`);
  const schemata = new RegExp(`^schemata:${databaseId}:.*`);
  const meta = new RegExp(`^metaschema:api:${databaseId}`);

  if (!opts.api.isPublic) {
    graphileCache.forEach((_, k: string) => {
      if (api.test(k) || schemata.test(k) || meta.test(k)) {
        evictServiceKey(k);
      }
    });
  }

  // Every entry this database resolved to goes, by the id the entry carries:
  // a hostname whose row was removed is no longer listed below, and its key
  // must not outlive the row.
  const resolved: string[] = [];
  svcCache.forEach((entry: { databaseId?: string } | undefined, key: string) => {
    if (entry?.databaseId === databaseId) resolved.push(key);
  });
  for (const key of resolved) {
    evictServiceKey(key);
  }

  // The domains plane sits behind member RLS; the login reads it through the
  // login-only SECURITY DEFINER reader, which resolves the plane itself.
  const svc = await pgPool.query<{ hostname: string }>(
    `SELECT hostname FROM function_resolution.api_hostnames($1) AS hostname`,
    [databaseId]
  );

  if (svc.rowCount === 0) return;

  for (const row of svc.rows) {
    const key: string | undefined = row.hostname || undefined;
    if (key && generationOf(key) <= flushSeq) {
      evictServiceKey(key);
    }
  }
};

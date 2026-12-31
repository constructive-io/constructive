import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

import { Logger } from '@pgpmjs/logger';
import express from 'express';
import { grafserv } from 'grafserv/express/v4';
import { RealtimeManager } from 'graphile-realtime-subscriptions';
import { postgraphile } from 'postgraphile';

import { awaitGraphileBuildReadiness } from './build-readiness';
import { disposeUncachedEntry, type GraphileCacheEntry, MIN_ENTRY_HEAP_BYTES } from './graphile-cache';
import { createPresetServicesReleaser } from './preset-services';

const log = new Logger('graphile-cache:create');

/**
 * The listener node of one RealtimeManager. The database keys a node's cursor
 * and its subscriber rows by this id, and a stopping manager deletes them, so
 * no two managers may share it: not the pods of a deployment, and not an old
 * and a new handler for the same key in one process. The cache key keeps logs
 * readable; the suffix after `#` makes the id unique.
 */
const realtimeNodeId = (cacheKey: string): string => `graphile-cache:${cacheKey}#${randomUUID()}`;

interface GraphileInstanceOptions {
  preset: any;
  cacheKey: string;
  /** Database whose pool `preset` queries; disposing that pool evicts the entry. */
  database?: string;
  /**
   * When true, a RealtimeManager is created and started alongside the
   * PostGraphile instance.  The pool is extracted from the preset's
   * pgServices (managed by pg-cache) rather than passed separately.
   */
  enableRealtime?: boolean;
  realtimeSchema?: string;
}

/**
 * Create a PostGraphile v5 instance backed by grafserv/express.
 *
 * This is the shared factory used by both graphql/server and graphql/explorer
 * to spin up a fully-initialised PostGraphile handler that fits into the
 * graphile-cache LRU cache.
 *
 * Callers are responsible for building the `GraphileConfig.Preset` (including
 * pgServices, grafserv options, grafast context, etc.) before passing it here.
 *
 * When `enableRealtime` is true, a RealtimeManager is created that bridges
 * cursor-tracked events from `drain_changes()` into the PostGraphile
 * instance's PgSubscriber EventEmitter.  Both `pgSubscriber` and the pg
 * pool are extracted from the resolved preset's pgServices — no separate
 * pool parameter is needed.
 *
 * `heapBytes` is the heap growth across the build, which the cache uses as the
 * entry's size. Builds running concurrently count each other's allocations,
 * so the estimate errs towards evicting early.
 */
export const createGraphileInstance = async (
  opts: GraphileInstanceOptions
): Promise<GraphileCacheEntry> => {
  const { preset, cacheKey, database, enableRealtime = false, realtimeSchema } = opts;

  const heapBefore = process.memoryUsage().heapUsed;
  const pgl = postgraphile(preset);
  const resolvedPreset = pgl.getResolvedPreset();
  const releasePresetServices = createPresetServicesReleaser(resolvedPreset);
  const serv = pgl.createServ(grafserv);

  const handler = express();
  const httpServer = createServer(handler);
  let failedBuildReleasePromise: Promise<void> | null = null;
  const releaseFailedBuild = (): Promise<void> => {
    if (failedBuildReleasePromise) return failedBuildReleasePromise;
    failedBuildReleasePromise = (async () => {
      const failures: unknown[] = [];
      try {
        await pgl.release();
      } catch (error) {
        failures.push(error);
      }
      try {
        await releasePresetServices();
      } catch (error) {
        failures.push(error);
      }
      if (failures.length === 1) throw failures[0];
      if (failures.length > 1) throw new AggregateError(failures, 'Graphile service cleanup failed');
    })();
    return failedBuildReleasePromise;
  };

  await awaitGraphileBuildReadiness({
    schemaResult: pgl.getSchema(),
    addTo: () => serv.addTo(handler, httpServer),
    ready: () => serv.ready(),
    release: releaseFailedBuild,
    onReleaseError: () => {
      log.error(
        'Graphile build cleanup failed',
        { stage: 'failed-build-release' }
      );
    }
  });

  const heapBytes = Math.max(
    process.memoryUsage().heapUsed - heapBefore,
    MIN_ENTRY_HEAP_BYTES
  );

  const entry: GraphileCacheEntry = {
    pgl,
    serv,
    handler,
    httpServer,
    cacheKey,
    database,
    createdAt: Date.now(),
    heapBytes,
    releasePresetServices
  };

  if (enableRealtime && realtimeSchema) {
    try {
      // Extract PgSubscriber and pool from the resolved preset's pgServices.
      // The pool is the same instance managed by pg-cache (via getPgPool)
      // and threaded into the preset by makePgService({ pool, schemas }).
      const pgService = (resolvedPreset as any).pgServices?.[0];
      const pgSubscriber = pgService?.pgSubscriber ?? null;
      const pool = pgService?.adaptorSettings?.pool ?? null;

      if (!pgSubscriber) {
        throw new Error(`PostGraphile[${cacheKey}] has no pgSubscriber for realtime`);
      } else if (!pool) {
        throw new Error(`PostGraphile[${cacheKey}] has no pool in pgService for realtime`);
      } else {
        const manager = new RealtimeManager({
          pgSubscriber,
          pool,
          nodeId: realtimeNodeId(cacheKey),
          schema: realtimeSchema,
        });

        entry.realtimeManager = manager;
        await manager.start();
        log.info(`RealtimeManager started for PostGraphile[${cacheKey}]`);
      }
    } catch (err) {
      try {
        await disposeUncachedEntry(entry);
      } catch (cleanupError) {
        throw new AggregateError([err, cleanupError], `Realtime startup and cleanup failed for PostGraphile[${cacheKey}]`, { cause: err });
      }
      throw err;
    }
  }

  return entry;
};

import { Logger } from '@pgpmjs/logger';
import { QuoteUtils } from '@pgsql/quotes';
import { LRUCache } from 'lru-cache';

import type { BucketConfig,StorageModuleConfig } from './types';

const log = new Logger('graphile-presigned-url:cache');

// --- Defaults ---
const DEFAULT_UPLOAD_URL_EXPIRY_SECONDS = 900; // 15 minutes
const DEFAULT_DOWNLOAD_URL_EXPIRY_SECONDS = 3600; // 1 hour
const DEFAULT_MAX_FILE_SIZE = 200 * 1024 * 1024; // 200MB
const DEFAULT_MAX_FILENAME_LENGTH = 1024;
const DEFAULT_CACHE_TTL_SECONDS = process.env.NODE_ENV === 'development' ? 300 : 3600;
const DEFAULT_MAX_BULK_FILES = 100;
const DEFAULT_MAX_BULK_TOTAL_SIZE = 1073741824; // 1GB

const FIVE_MINUTES_MS = 1000 * 60 * 5;
const ONE_HOUR_MS = 1000 * 60 * 60;

// Track only active reads, not an ever-growing generation map. A schema flush
// may race a query started under the previous schema; let that request finish,
// but do not let its result refill the cache after invalidation.
const pendingReads = new Set<{
  databaseId: string;
  kind: 'module' | 'bucket';
  invalidated: boolean;
}>();

async function readAndCache<T>(
  databaseId: string,
  kind: 'module' | 'bucket',
  read: () => Promise<T>,
  publish: (value: T) => void,
): Promise<T> {
  const pending = { databaseId, kind, invalidated: false };
  pendingReads.add(pending);
  try {
    const value = await read();
    if (!pending.invalidated) publish(value);
    return value;
  } finally {
    pendingReads.delete(pending);
  }
}

/**
 * LRU cache for per-database StorageModuleConfig.
 *
 * Each PostGraphile instance serves a single database, but the presigned URL
 * plugin needs to know the generated table names (buckets, files)
 * and their schemas. This cache avoids re-querying metaschema
 * on every request.
 *
 * Pattern: same as graphile-cache's LRU with TTL-based eviction. The TTL
 * counts from the load, not the last read, so a changed row is picked up
 * within one TTL however steadily the entry is being read.
 */
const storageModuleCache = new LRUCache<string, StorageModuleConfig>({
  max: 50,
  ttl: process.env.NODE_ENV === 'development' ? FIVE_MINUTES_MS : ONE_HOUR_MS,
});

interface SiteSurfaceModuleRow {
  database_id: string;
  scope: string;
  storage_key: string;
  sites_schema: string;
  sites_table: string;
}

const siteSurfaceModuleCache = new LRUCache<string, SiteSurfaceModuleRow[]>({
  max: 50,
  ttl: process.env.NODE_ENV === 'development' ? FIVE_MINUTES_MS : ONE_HOUR_MS,
});

/**
 * Resolve ALL storage modules of the request's own database (its
 * jwt.claims.database_id), whatever their scope, through the claim-scoped
 * SECURITY DEFINER reader: RLS hides storage_module from a tenant's end users. Returns each module with its entity table names so callers can
 * classify entity-keyed planes and resolve owners.
 *
 * Endpoint, provider and region are always the platform database's `platform`
 * plane — the only object store the deployment's STORAGE_* credentials belong
 * to — and `connection_overrides` names any a row sets differently, which
 * signing then refuses. A NULL `public_url_prefix` inherits the platform's.
 * All in this same (cached) query.
 */
const ALL_STORAGE_MODULES_QUERY = `
  SELECT * FROM function_resolution.storage_modules()
`;

interface StorageModuleRow {
  id: string;
  scope: string;
  key: string;
  entity_table_id: string | null;
  buckets_schema: string;
  buckets_table: string;
  files_schema: string;
  files_table: string;
  private_schema: string | null;
  endpoint: string | null;
  public_url_prefix: string | null;
  provider: string | null;
  region: string | null;
  connection_overrides: string[] | null;
  allowed_origins: string[] | null;
  upload_url_expiry_seconds: number | null;
  download_url_expiry_seconds: number | null;
  default_max_file_size: number | null;
  max_filename_length: number | null;
  cache_ttl_seconds: number | null;
  max_bulk_files: number | null;
  max_bulk_total_size: number | null;
  has_path_shares: boolean;
  has_versioning: boolean;
  has_content_hash: boolean;
  entity_schema: string | null;
  entity_table: string | null;
}

/**
 * Build a StorageModuleConfig from a raw DB row.
 */
function buildConfig(row: StorageModuleRow): StorageModuleConfig {
  const cacheTtlSeconds = row.cache_ttl_seconds ?? DEFAULT_CACHE_TTL_SECONDS;
  return {
    id: row.id,
    bucketsQualifiedName: QuoteUtils.quoteQualifiedIdentifier(row.buckets_schema, row.buckets_table),
    filesQualifiedName: QuoteUtils.quoteQualifiedIdentifier(row.files_schema, row.files_table),
    recorderQualifiedName: row.private_schema
      ? QuoteUtils.quoteQualifiedIdentifier(row.private_schema, `${row.files_table}_record_file`)
      : null,
    bucketPhysicalNameQualifiedName: row.private_schema
      ? QuoteUtils.quoteQualifiedIdentifier(row.private_schema, `${row.buckets_table}_physical_name`)
      : null,
    schemaName: row.buckets_schema,
    bucketsTableName: row.buckets_table,
    filesTableName: row.files_table,
    scope: row.scope,
    key: row.key,
    entityTableId: row.entity_table_id,
    entityQualifiedName: row.entity_schema && row.entity_table
      ? QuoteUtils.quoteQualifiedIdentifier(row.entity_schema, row.entity_table)
      : null,
    endpoint: row.endpoint,
    publicUrlPrefix: row.public_url_prefix,
    provider: row.provider,
    region: row.region,
    connectionOverrides: row.connection_overrides ?? [],
    allowedOrigins: row.allowed_origins,
    uploadUrlExpirySeconds: row.upload_url_expiry_seconds ?? DEFAULT_UPLOAD_URL_EXPIRY_SECONDS,
    downloadUrlExpirySeconds: row.download_url_expiry_seconds ?? DEFAULT_DOWNLOAD_URL_EXPIRY_SECONDS,
    defaultMaxFileSize: row.default_max_file_size ?? DEFAULT_MAX_FILE_SIZE,
    maxFilenameLength: row.max_filename_length ?? DEFAULT_MAX_FILENAME_LENGTH,
    cacheTtlSeconds,
    hasPathShares: row.has_path_shares ?? false,
    hasVersioning: row.has_versioning ?? false,
    hasContentHash: row.has_content_hash ?? false,
    maxBulkFiles: row.max_bulk_files ?? DEFAULT_MAX_BULK_FILES,
    maxBulkTotalSize: row.max_bulk_total_size ?? DEFAULT_MAX_BULK_TOTAL_SIZE,
  };
}

export async function loadAllSiteSurfaceModules(
  pgClient: { query: (opts: { text: string }) => Promise<{ rows: unknown[] }> },
  databaseId: string,
): Promise<SiteSurfaceModuleRow[]> {
  const cached = siteSurfaceModuleCache.get(databaseId);
  if (cached) return cached;

  return readAndCache(databaseId, 'module', async () => {
    const result = await pgClient.query({
      text: 'SELECT database_id, scope, storage_key, sites_schema, sites_table FROM function_resolution.site_surface_modules()',
    });
    return result.rows as SiteSurfaceModuleRow[];
  }, (modules) => {
    if (modules.length > 0) siteSurfaceModuleCache.set(databaseId, modules);
  });
}

/**
 * Resolve the storage module that owns a specific file by probing all file tables.
 *
 * Since UUIDs are globally unique, exactly one table will contain the file.
 *
 * @param pgClient - A pg client from the Graphile context
 * @param databaseId - The metaschema database UUID
 * @param fileId - The file UUID to look up
 * @returns Object with the storage config and file row, or null if not found
 */
export async function resolveStorageModuleByFileId(
  pgClient: { query: (opts: { text: string; values?: unknown[] }) => Promise<{ rows: unknown[] }> },
  databaseId: string,
  fileId: string,
): Promise<{ storageConfig: StorageModuleConfig; file: { id: string; key: string; mime_type: string; bucket_id: string } } | null> {
  // Load all storage modules for this database
  log.debug(`Resolving file ${fileId} across all storage modules for database ${databaseId}`);

  const allConfigs = (await pgClient.query({ text: ALL_STORAGE_MODULES_QUERY })).rows.map(
    (row: unknown) => buildConfig(row as StorageModuleRow),
  );

  // Probe each module's files table for the fileId
  for (const config of allConfigs) {
    const fileResult = await pgClient.query({
      text: `SELECT id, key, mime_type, bucket_id
       FROM ${config.filesQualifiedName}
       WHERE id = $1
       LIMIT 1`,
      values: [fileId],
    });
    if (fileResult.rows.length > 0) {
      const file = fileResult.rows[0] as { id: string; key: string; mime_type: string; bucket_id: string };
      return { storageConfig: config, file };
    }
  }

  return null;
}

/**
 * Load all storage modules for a database, using the LRU cache.
 *
 * Returns an array of all StorageModuleConfig entries (app-level + entity-scoped).
 * The result is cached per-database so subsequent calls avoid the DB query.
 */
export async function loadAllStorageModules(
  pgClient: { query: (opts: { text: string; values?: unknown[] }) => Promise<{ rows: unknown[] }> },
  databaseId: string,
): Promise<StorageModuleConfig[]> {
  const cacheKey = `storage:${databaseId}:all-list`;
  const cached = storageModuleCache.get(cacheKey);
  if (cached) {
    return (cached as any)._allConfigs as StorageModuleConfig[];
  }

  log.debug(`Loading all storage modules for database ${databaseId}`);
  return readAndCache(databaseId, 'module', async () => {
    const result = await pgClient.query({ text: ALL_STORAGE_MODULES_QUERY });
    return (result.rows as StorageModuleRow[]).map(buildConfig);
  }, (configs) => {
    // Avoid caching a database that has no storage modules yet.
    if (configs.length > 0) {
      const sentinel = { ...configs[0], _allConfigs: configs } as any;
      storageModuleCache.set(cacheKey, sentinel);
    }
  });
}

/**
 * Resolve the storage module config from a PostGraphile pgCodec.
 *
 * Matches the codec's schema + table name against cached storage modules.
 * Works for both files codecs (@storageFiles) and buckets codecs (@storageBuckets).
 *
 * @param pgCodec - The PostGraphile codec (has extensions.pg.schemaName, name)
 * @param allConfigs - All storage module configs for this database
 * @returns The matching StorageModuleConfig or null
 */
export function resolveStorageConfigFromCodec(
  pgCodec: { name: string; extensions?: { pg?: { schemaName?: string; name?: string } }; sqlType?: string },
  allConfigs: StorageModuleConfig[],
): StorageModuleConfig | null {
  const schemaName = pgCodec.extensions?.pg?.schemaName;
  const tableName = pgCodec.extensions?.pg?.name ?? pgCodec.name;

  if (!schemaName || !tableName) return null;

  return allConfigs.find((c) =>
    (c.filesTableName === tableName && c.schemaName === schemaName) ||
    (c.bucketsTableName === tableName && c.schemaName === schemaName),
  ) || null;
}

// --- Bucket metadata cache ---

/**
 * LRU cache for per-database bucket metadata.
 *
 * Buckets are essentially static config — created once and rarely changed.
 * A cache hit still reads the bucket's id under the caller's RLS: callers of
 * the same database do not all see the same buckets (an unapproved user sees
 * none), so the cached config is returned only when that visible id matches.
 *
 * Only reconciled rows are cached: a row without a recorded `physical_name`
 * is still waiting on the reconciler, so it is re-read until the name lands
 * rather than pinned as not-reconciled for a whole TTL.
 *
 * Keys: `bucket:${databaseId}:${storageModuleId}:${bucketKey}`
 * TTL: same as storage module cache (5min dev / 1hr prod), counted from the load
 */
const bucketCache = new LRUCache<string, BucketConfig>({
  max: 500, // many buckets across many databases
  ttl: process.env.NODE_ENV === 'development' ? FIVE_MINUTES_MS : ONE_HOUR_MS,
});

/**
 * Normalize the recorded physical coordinate at the DB boundary.
 *
 * A bucket row either carries a recorded coordinate or it does not; SQL nulls
 * and absent columns both mean "never provisioned". Collapsing them here is
 * the single place that shape is interpreted — callers branch on `string`
 * vs `null` and never coalesce a bucket name into existence.
 */
/**
 * The recorded physical bucket of a file the caller already read under RLS.
 *
 * A reader may see a file (public, or path-shared) without seeing its bucket
 * row, so the bucket table is not read directly. The storage module's
 * generated `<buckets>_physical_name` reader (SECURITY DEFINER, scoped to the
 * caller's claimed database) returns only the bucket's coordinate; it runs on
 * the caller's own request lane. The visible file row is the authorization.
 *
 * Returns null when no physical bucket was recorded (never provisioned, so no
 * object can exist).
 */
export async function readBucketPhysicalName(
  pgClient: { query(opts: { text: string; values?: unknown[] }): Promise<{ rows: Array<Record<string, unknown>> }> },
  config: StorageModuleConfig,
  bucketId: string,
): Promise<string | null> {
  if (!config.bucketPhysicalNameQualifiedName) {
    throw new Error(`STORAGE_BUCKET_READER_MISSING: storage module ${config.id} records no private schema`);
  }
  const result = await pgClient.query({
    text: `SELECT ${config.bucketPhysicalNameQualifiedName}($1) AS physical_name`,
    values: [bucketId],
  });
  return storedPhysicalName(result.rows[0] as { physical_name?: string | null });
}

export function storedPhysicalName(row: { physical_name?: string | null }): string | null {
  return row.physical_name == null ? null : row.physical_name;
}

/**
 * Resolve bucket metadata for a given database + bucket key, using the LRU cache.
 *
 * On cache miss, queries the bucket table (RLS-enforced via pgSettings on
 * the pgClient). On cache hit, returns the cached metadata only if the caller
 * can see a bucket with the cached id under the same key.
 *
 * @param pgClient - A pg client from the Graphile context
 * @param storageConfig - The resolved StorageModuleConfig for this database/scope
 * @param databaseId - The metaschema database UUID (used as cache key prefix)
 * @param bucketKey - The bucket key (e.g., "public", "private")
 * @param ownerId - Optional owner entity ID for entity-scoped bucket lookup
 * @param byDatabase - The plane is database-keyed: read the bucket of `databaseId` only
 * @returns BucketConfig or null if the bucket doesn't exist / isn't accessible
 */
export async function getBucketConfig(
  pgClient: { query: (opts: { text: string; values?: unknown[] }) => Promise<{ rows: unknown[] }> },
  storageConfig: StorageModuleConfig,
  databaseId: string,
  bucketKey: string,
  ownerId?: string,
  byDatabase = false,
): Promise<BucketConfig | null> {
  const cacheKey = `bucket:${databaseId}:${storageConfig.id}:${bucketKey}${ownerId ? `:${ownerId}` : ''}`;
  // Entity-keyed planes (the module records an entity table) use the
  // (owner_id, key) composite lookup; app- and database-scope planes just use key.
  // Database-keyed planes hold every database's buckets under the same keys.
  const isEntityScoped = storageConfig.entityTableId !== null;
  const hasOwner = ownerId && isEntityScoped;
  const scopeFilter = byDatabase ? ` AND database_id = $${hasOwner ? 3 : 2}` : '';
  const where = `${hasOwner ? 'key = $1 AND owner_id = $2' : 'key = $1'}${scopeFilter}`;
  const values = [bucketKey, ...(hasOwner ? [ownerId] : []), ...(byDatabase ? [databaseId] : [])];

  const cached = bucketCache.get(cacheKey);
  if (cached) {
    const visible = await pgClient.query({
      text: `SELECT id FROM ${storageConfig.bucketsQualifiedName} WHERE ${where} LIMIT 1`,
      values,
    });
    const visibleId = (visible.rows[0] as { id?: string } | undefined)?.id;
    if (!visibleId) return null;
    if (visibleId === cached.id) return cached;
  }

  log.debug(`Bucket cache miss for ${databaseId}:${bucketKey}${ownerId ? ` (owner=${ownerId})` : ''}, querying DB...`);

  return readAndCache(databaseId, 'bucket', async () => {
    const result = await pgClient.query({
      text: `SELECT id, key, type, is_public, ${isEntityScoped ? 'owner_id,' : ''} allowed_mime_types, max_file_size, allow_custom_keys, physical_name
           FROM ${storageConfig.bucketsQualifiedName}
           WHERE ${where}
           LIMIT 1`,
      values,
    });

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0] as {
      id: string;
      key: string;
      type: string;
      is_public: boolean;
      owner_id: string | null;
      allowed_mime_types: string[] | null;
      max_file_size: number | null;
      allow_custom_keys: boolean;
      physical_name: string | null;
    };

    const config: BucketConfig = {
      id: row.id,
      key: row.key,
      type: row.type as BucketConfig['type'],
      is_public: row.is_public,
      owner_id: row.owner_id ?? null,
      allowed_mime_types: row.allowed_mime_types,
      max_file_size: row.max_file_size,
      allow_custom_keys: row.allow_custom_keys ?? false,
      physical_name: storedPhysicalName(row),
    };

    if (config.physical_name === null) {
      log.debug(`Bucket ${databaseId}:${bucketKey} (id=${config.id}) has no physical name yet; not caching`);
      return config;
    }

    return config;
  }, (config) => {
    if (config?.physical_name != null) bucketCache.set(cacheKey, config);
  });
}

/**
 * Clear storage discovery and bucket metadata for one database (or all).
 * Schema invalidation must clear both and fence reads already in flight.
 */
export function clearStorageModuleCache(databaseId?: string): void {
  for (const pending of pendingReads) {
    if (databaseId === undefined || pending.databaseId === databaseId) pending.invalidated = true;
  }
  if (databaseId === undefined) {
    storageModuleCache.clear();
    siteSurfaceModuleCache.clear();
  } else {
    storageModuleCache.delete(`storage:${databaseId}:all-list`);
    siteSurfaceModuleCache.delete(databaseId);
  }
  clearBucketCache(databaseId);
}

/**
 * Clear cached bucket entries for a specific database.
 * Useful when bucket config changes are detected.
 */
export function clearBucketCache(databaseId?: string): void {
  for (const pending of pendingReads) {
    if (pending.kind === 'bucket' && (databaseId === undefined || pending.databaseId === databaseId)) {
      pending.invalidated = true;
    }
  }
  if (databaseId === undefined) {
    bucketCache.clear();
    return;
  }
  // Evict all entries for this database
  const prefix = `bucket:${databaseId}:`;
  for (const key of bucketCache.keys()) {
    if (key.startsWith(prefix)) {
      bucketCache.delete(key);
    }
  }
}

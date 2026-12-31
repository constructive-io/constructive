// Shared TTL cache for out-of-band CLI model probes and in-session model discovery.

import type { ModelInfo } from '../../contracts.js';

export const DEFAULT_MODEL_PROBE_CACHE_TTL_MS = 5 * 60 * 1_000;

type CacheEntry = { models: ModelInfo[]; fetchedAt: number };

export type ModelProbeCacheOptions = {
  ttlMs?: number;
  now?: () => number;
  initialModels?: readonly ModelInfo[];
};

export type ModelProbeResolveOptions = {
  binaryPath: string;
  authSummary?: string;
  force?: boolean;
  skipFetch?: boolean;
  fetcher: () => Promise<ModelInfo[] | undefined>;
};

export type RecordSessionDiscoveryOptions = {
  binaryPath?: string;
  authSummary?: string;
  allowCacheSync?: boolean;
};

export class ModelProbeCache {
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly initialModels: readonly ModelInfo[] | undefined;
  private readonly entries = new Map<string, CacheEntry>();
  private readonly lastAuthSummaryByBinary = new Map<string, string>();
  private lastProbedBinaryPath: string | undefined;
  private unscopedPending: CacheEntry | undefined;
  private currentModels: ModelInfo[] | undefined;

  constructor(options: ModelProbeCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_MODEL_PROBE_CACHE_TTL_MS;
    this.now = options.now ?? Date.now;
    this.initialModels = options.initialModels && [...options.initialModels];
    this.currentModels = this.initialModels && [...this.initialModels];
  }

  static makeKey(binaryPath: string, authSummary?: string): string {
    return `${binaryPath}\0${authSummary ?? ''}`;
  }

  getLastBinaryPath(): string | undefined {
    return this.lastProbedBinaryPath;
  }
  getLastAuthSummary(binaryPath: string): string | undefined {
    return this.lastAuthSummaryByBinary.get(binaryPath);
  }
  setLastAuthSummary(binaryPath: string, authSummary: string): void {
    this.lastAuthSummaryByBinary.set(binaryPath, authSummary);
  }
  getModels(): ModelInfo[] | undefined {
    return this.currentModels ? [...this.currentModels] : undefined;
  }

  recordSessionDiscovery(
    models: readonly ModelInfo[],
    options: RecordSessionDiscoveryOptions = {},
  ): void {
    if (models.length === 0) return;
    this.currentModels = [...models];
    if (options.allowCacheSync === false) return;

    const entry: CacheEntry = { models: [...models], fetchedAt: this.now() };
    const binPath = options.binaryPath ?? this.lastProbedBinaryPath;
    if (!binPath) {
      this.unscopedPending = entry;
      return;
    }
    this.unscopedPending = undefined;
    const authSummary = options.authSummary ?? this.lastAuthSummaryByBinary.get(binPath) ?? '';
    this.entries.set(ModelProbeCache.makeKey(binPath, authSummary), entry);
  }

  async resolve(options: ModelProbeResolveOptions): Promise<ModelInfo[] | undefined> {
    const prevAuthSummary = this.lastAuthSummaryByBinary.get(options.binaryPath);
    const normalizedAuthSummary = options.authSummary ?? '';
    this.lastProbedBinaryPath = options.binaryPath;
    this.lastAuthSummaryByBinary.set(options.binaryPath, normalizedAuthSummary);
    if (options.skipFetch) return this.getModels();

    const key = ModelProbeCache.makeKey(options.binaryPath, normalizedAuthSummary);
    const currentNow = this.now();
    const isFresh = (entry: CacheEntry) => currentNow - entry.fetchedAt < this.ttlMs;
    let cached = this.entries.get(key);

    // Promote a fresh unscoped session discovery recorded before the first `probe()`.
    if (!cached && prevAuthSummary === undefined) {
      if (normalizedAuthSummary !== '') {
        const unscopedKey = ModelProbeCache.makeKey(options.binaryPath, '');
        const unscopedByBin = this.entries.get(unscopedKey);
        if (unscopedByBin) {
          this.entries.delete(unscopedKey);
          if (isFresh(unscopedByBin)) {
            this.entries.set(key, unscopedByBin);
            cached = unscopedByBin;
          }
        }
      }
      if (!cached && this.unscopedPending) {
        const pending = this.unscopedPending;
        this.unscopedPending = undefined;
        if (isFresh(pending)) {
          this.entries.set(key, pending);
          cached = pending;
        }
      }
    }

    if (!options.force && cached && isFresh(cached)) {
      this.currentModels = [...cached.models];
      return [...cached.models];
    }

    let fetched: ModelInfo[] | undefined;
    try {
      fetched = await options.fetcher();
    } catch {
      fetched = undefined;
    }

    if (fetched && fetched.length > 0) {
      this.entries.set(key, { models: [...fetched], fetchedAt: this.now() });
      this.currentModels = [...fetched];
      return [...fetched];
    }
    if (cached) {
      this.currentModels = [...cached.models];
      return [...cached.models];
    }
    this.currentModels = this.initialModels && [...this.initialModels];
    return this.getModels();
  }
}

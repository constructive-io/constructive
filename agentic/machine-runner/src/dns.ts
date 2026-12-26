import { execFile } from 'child_process';
import { lookup as systemLookup, LookupAddress, LookupAllOptions, LookupOneOptions, LookupOptions } from 'dns';
import { isIP, LookupFunction } from 'net';

export type DnsCommandRunner = (file: string, args: string[]) => Promise<unknown>;

export interface DnsFlushOptions {
  platform?: NodeJS.Platform;
  runCommand?: DnsCommandRunner;
}

export interface DnsFlushResult {
  flushed: boolean;
  adminRequired: boolean;
  detail: string;
}

const runFile: DnsCommandRunner = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 3_000 }, (err, _stdout, stderr) => {
    if (err) reject(Object.assign(err, { stderr }));
    else resolve(undefined);
  });
});

function failedCommand(file: string, error: unknown): DnsFlushResult {
  const err = error as (NodeJS.ErrnoException & { stderr?: string }) | undefined;
  const detail = [err?.message ?? String(error), err?.stderr?.trim()].filter(Boolean).join(' ');
  return {
    flushed: false,
    adminRequired: err?.code === 'EACCES' || err?.code === 'EPERM' ||
      /permission denied|operation not permitted|access denied|not authori[sz]ed|authentication (?:is )?required|\b(?:root|sudo|polkit)\b/i.test(detail),
    detail: `${file}: ${detail}`
  };
}

export async function flushDnsCache(options: DnsFlushOptions = {}): Promise<DnsFlushResult> {
  const { platform = process.platform, runCommand = runFile } = options;
  const run = async (file: string, args: string[]): Promise<DnsFlushResult> => {
    try {
      await runCommand(file, args);
      return { flushed: true, adminRequired: false, detail: `${file} succeeded` };
    } catch (err) {
      return failedCommand(file, err);
    }
  };

  if (platform === 'darwin') {
    const system = await run('dscacheutil', ['-flushcache']);
    const responder = await run('killall', ['-HUP', 'mDNSResponder']);
    return {
      flushed: system.flushed && responder.flushed,
      adminRequired: system.adminRequired || responder.adminRequired,
      detail: `${system.detail}; ${responder.detail}`
    };
  }
  if (platform === 'linux') {
    try {
      await runCommand('resolvectl', ['flush-caches']);
      return { flushed: true, adminRequired: false, detail: 'resolvectl succeeded' };
    } catch (err) {
      if ((err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        return run('systemd-resolve', ['--flush-caches']);
      }
      return failedCommand('resolvectl', err);
    }
  }
  return { flushed: false, adminRequired: false, detail: `DNS cache flush is unsupported on ${platform}` };
}

export interface DnsFallbackRecord extends LookupAddress {
  recordedAt: number;
}

export interface DnsFallbackCacheOptions {
  ttlMs?: number;
  now?: () => number;
}

export class DnsFallbackCache {
  private readonly records = new Map<string, DnsFallbackRecord[]>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: DnsFallbackCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? 24 * 60 * 60_000;
    this.now = options.now ?? Date.now;
  }

  record(hostname: string, addresses: LookupAddress | readonly LookupAddress[]): void {
    const candidates: readonly LookupAddress[] = 'address' in addresses ? [addresses] : addresses;
    const recordedAt = this.now();
    const records = candidates
      .filter(({ address, family }) => (family === 4 || family === 6) && isIP(address) === family)
      .map(({ address, family }) => ({ address, family, recordedAt }));
    if (records.length) this.records.set(hostname.toLowerCase(), records);
  }

  get(hostname: string): DnsFallbackRecord | undefined {
    return this.getAll(hostname)[0];
  }

  getAll(hostname: string): DnsFallbackRecord[] {
    const key = hostname.toLowerCase();
    const records = this.records.get(key);
    if (!records) return [];
    const ageMs = this.now() - records[0].recordedAt;
    if (ageMs < 0 || ageMs >= this.ttlMs) {
      this.records.delete(key);
      return [];
    }
    return records.map(record => ({ ...record }));
  }
}

export type DnsLookupEvent =
  | { type: 'flush'; hostname: string; result: DnsFlushResult }
  | { type: 'fallback'; hostname: string; record: DnsFallbackRecord };

export interface ResilientLookupOptions {
  lookup?: LookupFunction;
  cache?: DnsFallbackCache;
  flush?: () => Promise<DnsFlushResult>;
  flushCooldownMs?: number;
  now?: () => number;
  onEvent?: (event: DnsLookupEvent) => void;
}

type LookupCallback = Parameters<LookupFunction>[2];
type LookupOneCallback = (err: NodeJS.ErrnoException | null, address: string, family: number) => void;

export interface ResilientLookup extends LookupFunction {
  (hostname: string, options: number | LookupOneOptions, callback: LookupOneCallback): void;
  (hostname: string, options: LookupAllOptions,
    callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void): void;
  (hostname: string, callback: LookupOneCallback): void;
}

export function createResilientLookup(options: ResilientLookupOptions = {}): ResilientLookup {
  const {
    lookup = systemLookup, now = Date.now, cache = new DnsFallbackCache({ now }),
    flush = flushDnsCache, flushCooldownMs = 60_000, onEvent
  } = options;
  let lastFlush: number | undefined;
  let inFlight: Promise<DnsFlushResult> | undefined;

  function flushOnce(hostname: string): Promise<DnsFlushResult> | undefined {
    if (inFlight) return inFlight;
    const startedAt = now();
    if (lastFlush !== undefined && startedAt >= lastFlush && startedAt - lastFlush < flushCooldownMs) {
      return undefined;
    }
    lastFlush = startedAt;
    inFlight = Promise.resolve().then(() => flush())
      .catch(error => failedCommand('DNS cache flush', error))
      .then(result => {
        onEvent?.({ type: 'flush', hostname, result });
        return result;
      })
      .finally(() => { inFlight = undefined; });
    return inFlight;
  }

  function resolve(hostname: string, lookupOptions: LookupOptions, callback: LookupCallback): void {
    const fallback = (error: NodeJS.ErrnoException, address: string | LookupAddress[], family?: number) => {
      const requested = lookupOptions.family;
      const requestedFamily = requested === 'IPv4' ? 4 : requested === 'IPv6' ? 6 : requested;
      const records = cache.getAll(hostname).filter(record => !requestedFamily || requestedFamily === record.family);
      const [record] = records;
      if (!record) {
        callback(error, address, family);
        return;
      }
      const { address: cachedAddress, family: cachedFamily } = record;
      onEvent?.({ type: 'fallback', hostname, record });
      if (lookupOptions.all) callback(null, records.map(({ address, family }) => ({ address, family })));
      else callback(null, cachedAddress, cachedFamily);
    };
    const attempt = (retry: boolean) => {
      lookup(hostname, lookupOptions, (error, address, family) => {
        if (!error) {
          cache.record(hostname, Array.isArray(address) ? address : { address, family: family ?? 0 });
          callback(null, address, family);
          return;
        }
        if (error.code !== 'ENOTFOUND' && !error.code?.startsWith('EAI_')) {
          callback(error, address, family);
          return;
        }
        const flushing = retry ? flushOnce(hostname) : undefined;
        if (flushing) {
          void flushing.then(
            result => result.flushed ? attempt(false) : fallback(error, address, family),
            () => fallback(error, address, family)
          );
        } else {
          fallback(error, address, family);
        }
      });
    };
    attempt(true);
  }

  function resilientLookup(hostname: string, options: number | LookupOneOptions, callback: LookupOneCallback): void;
  function resilientLookup(hostname: string, options: LookupAllOptions,
    callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void): void;
  function resilientLookup(hostname: string, callback: LookupOneCallback): void;
  function resilientLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void;
  function resilientLookup(hostname: string, options: number | LookupOptions | LookupOneCallback,
    callback?: LookupOneCallback | LookupCallback |
      ((err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)): void {
    if (typeof options === 'function') resolve(hostname, {}, options as LookupCallback);
    else resolve(hostname, typeof options === 'number' ? { family: options } : options, callback as LookupCallback);
  }
  return resilientLookup;
}

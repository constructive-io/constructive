import { existsSync } from 'node:fs';
import path from 'node:path';

import {
  type DeployProgress,
  deploySite,
  type DeploySiteResult,
  type SiteDeployApiClient
} from '@constructive-io/site-deploy';

import { createSiteDeployClients } from '../graphql';
import { ensureAppOrigins, type OriginFinding, type OriginsBackend } from '../origins/ensure-origins';
import { type AppOrigins, originOf } from '../origins/origins';
import { type AuthSite, ensureAuthSite } from './auth-site';
import { authSiteApi } from './auth-site-gql';
import { type CorsPreflightResult, probeCorsPreflights } from './cors';
import { deploySiteByRoute, isBucketNotReconciledError, type PutRouteFile } from './route-upload';
import { makeSiteName } from './site-name';

export type DeployStaticAppOptions = {
  /** Static output directory (typically `<cwd>/packages/app/out`). */
  outDir: string;
  /** Tenant database id. */
  databaseId: string;
  /** Tenant database name. */
  databaseName: string;
  /** Published tenant app data GraphQL endpoint. */
  dataEndpoint: string;
  /** Published tenant auth GraphQL endpoint, when available. */
  authEndpoint?: string;
  /** Published tenant storage GraphQL endpoint. */
  storageEndpoint: string;
  /** Tenant app owner bearer token (from `constructive app login`). */
  ownerBearer: string;
  /** Project name used for initial site slug if no site is bound yet. */
  projectName?: string;
  /** Existing bound site, if any. */
  boundSite?: { siteId: string } | null;
  /** Optional origins backend for keeping CORS & storage origins synced with the deployed site. */
  originsBackend?: OriginsBackend;
  /** Additional origins (preview / dashboard) to keep listed alongside the deployed site. */
  origins?: Partial<AppOrigins>;
  /** Publish immediately (moves activeCommitId). Defaults to true. */
  publish?: boolean;
  /** Optional preview ref name. */
  preview?: string;
  /** Skip upload if release matches live manifest. Defaults to true. */
  skipIfUnchanged?: boolean;
  /** Hash and diff only without uploading. */
  dryRun?: boolean;
  /** Verify deployed URL responds with HTTP 2xx after publish. Defaults to true. */
  verifyLive?: boolean;
  /** Verify browser CORS after publishing and syncing origins. Defaults to the live-check setting. */
  verifyCors?: boolean;
  /** Optional fetch implementation for verification requests. */
  fetchImpl?: typeof fetch;
  /** Progress callback from `@constructive-io/site-deploy`. */
  onProgress?: (event: DeployProgress) => void;
  /** Cancellation signal. */
  signal?: AbortSignal;
  /** Optional custom PUT implementation (used in tests or route-based fallback). */
  putRouteFile?: PutRouteFile;
};

export type LiveCheckResult = {
  url: string;
  finalOrigin?: string;
  ok: boolean;
  status: number | null;
  error?: string;
};

export type DeployMode = 'cas' | 'route';

export type DeployStaticAppResult = {
  site: AuthSite;
  deploy: DeploySiteResult;
  mode: DeployMode;
  origins?: OriginFinding[];
  liveCheck?: LiveCheckResult;
  originMismatch?: { reported: string; final: string };
  corsChecks?: CorsPreflightResult[];
};

/**
 * Whether the backend serves versioned site releases. Reads one release through the generated client: a backend
 * without `SiteRelease.commitId` rejects the selection.
 */
export async function supportsCasSiteReleases(api: SiteDeployApiClient): Promise<boolean> {
  try {
    await api.siteRelease.findMany({ first: 1, select: { id: true, commitId: true } }).unwrap();
    return true;
  } catch {
    return false;
  }
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]'
  );
}

function upgradeSchemeForHttpsBackend(siteUrl: string, dataEndpoint: string): string {
  try {
    const api = new URL(dataEndpoint);
    const site = new URL(siteUrl);
    if (
      api.protocol === 'https:' &&
      site.protocol === 'http:' &&
      !site.port &&
      !isLoopbackHost(site.hostname)
    ) {
      return `https://${site.hostname}`;
    }
  } catch {
    // Keep siteUrl when either URL cannot be parsed.
  }
  return siteUrl;
}

export async function probeLiveSite(
  url: string,
  signal?: AbortSignal,
  options: { attempts?: number; gapMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<LiveCheckResult> {
  const attempts = options.attempts ?? 5;
  const gapMs = options.gapMs ?? 1_200;
  const fetchFn = options.fetchImpl ?? fetch;
  let lastStatus: number | null = null;
  let lastError: string | undefined;
  let finalOrigin: string | null = null;
  let resolvedUrl = url;
  if (signal?.aborted) {
    return { url, ok: false, status: null, error: 'aborted' };
  }
  for (let i = 0; i < attempts; i += 1) {
    if (signal?.aborted) {
      return { url, ok: false, status: null, error: 'aborted' };
    }
    const timeout = AbortSignal.timeout(10_000);
    const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const res = await fetchFn(url, { redirect: 'follow', signal: combinedSignal });
      if (signal?.aborted) {
        return { url, ok: false, status: null, error: 'aborted' };
      }
      lastStatus = res.status;
      finalOrigin = originOf(res.url);
      resolvedUrl = finalOrigin && (res.redirected || finalOrigin !== originOf(url)) ? finalOrigin : url;
      if (res.ok) {
        const body = await res.text();
        if (signal?.aborted) {
          return { url, ok: false, status: null, error: 'aborted' };
        }
        if (/<(?:!doctype\s+html\b|[a-z][\w:-]*(?:[\s/>]))/i.test(body)) {
          return { url: resolvedUrl, ...(finalOrigin ? { finalOrigin } : {}), ok: true, status: res.status };
        }
        lastError = body.trim() ? 'response body is not HTML' : 'empty response body';
      } else {
        await res.body?.cancel?.().catch(() => {});
        lastError = `HTTP ${res.status}`;
      }
    } catch (err) {
      if (signal?.aborted) {
        return { url, ok: false, status: null, error: 'aborted' };
      }
      lastStatus = null;
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (i + 1 < attempts) {
      const continued = await sleepWithSignal(gapMs, signal);
      if (!continued) {
        return { url, ok: false, status: null, error: 'aborted' };
      }
    }
  }
  return { url: resolvedUrl, ...(finalOrigin ? { finalOrigin } : {}), ok: false, status: lastStatus, error: lastError };
}

/**
 * Publishes a static build directory (`packages/app/out`) to Constructive static site hosting:
 *   1. Ensures a bucket-backed app site via `ensureAuthSite`, never the locked account site.
 *   2. Uploads deduplicated content-addressed assets & publishes an immutable release via `@constructive-io/site-deploy`.
 *   3. Probes the live site and follows redirects to determine its browser origin.
 *   4. Syncs CORS + storage `allowed_origins` when `originsBackend` is supplied, then verifies preflights.
 */
export async function deployStaticApp(options: DeployStaticAppOptions): Promise<DeployStaticAppResult> {
  const resolvedOut = path.resolve(options.outDir);
  if (!existsSync(resolvedOut)) {
    throw new Error(`Static build output directory does not exist: ${resolvedOut}. Run "pnpm build" first.`);
  }
  if (!existsSync(path.join(resolvedOut, 'index.html'))) {
    throw new Error(`Static build output is missing index.html at ${resolvedOut}. Run "pnpm build" and check your framework's static build output directory.`);
  }

  const siteApi = authSiteApi(options.dataEndpoint, options.ownerBearer);
  const site = await ensureAuthSite(siteApi, {
    bound: options.boundSite ?? null,
    newSiteName: () => makeSiteName(options.projectName || options.databaseName)
  });

  const { api: apiClient, storage: uploadApi } = createSiteDeployClients({
    dataEndpoint: options.dataEndpoint,
    storageEndpoint: options.storageEndpoint,
    bearer: options.ownerBearer,
    signal: options.signal
  });
  const ignore = (logicalPath: string) =>
    logicalPath === '.well-known' || logicalPath.startsWith('.well-known/');

  const casSupported = await supportsCasSiteReleases(apiClient);
  let deploy: DeploySiteResult;
  const mode: DeployMode = casSupported ? 'cas' : 'route';

  if (casSupported) {
    const casDeadline = Date.now() + 90_000;
    for (;;) {
      try {
        deploy = await deploySite({
          api: apiClient,
          uploadApi,
          siteId: site.siteId,
          databaseId: options.databaseId,
          source: resolvedOut,
          publish: options.publish !== false,
          preview: options.preview,
          skipIfUnchanged: options.skipIfUnchanged !== false,
          dryRun: options.dryRun,
          ignore,
          onProgress: options.onProgress,
          signal: options.signal
        });
        break;
      } catch (err) {
        if (!isBucketNotReconciledError(err) || options.signal?.aborted || Date.now() >= casDeadline) {
          throw err;
        }
        const continued = await sleepWithSignal(1_500, options.signal);
        if (!continued) throw err;
      }
    }
  } else {
    if (options.preview) {
      throw new Error('Preview releases require CAS site releases (SiteRelease.commitId) on the target backend.');
    }
    deploy = await deploySiteByRoute({
      api: uploadApi,
      siteId: site.siteId,
      outDir: resolvedOut,
      dryRun: options.dryRun,
      ignore,
      signal: options.signal,
      putFile: options.putRouteFile
    });
  }

  const canVerify = !options.dryRun && options.publish !== false && (deploy.published || deploy.unchanged);
  const liveCheck = canVerify && options.verifyLive !== false
    ? await probeLiveSite(site.siteUrl, options.signal, { fetchImpl: options.fetchImpl })
    : undefined;

  const effectiveSiteUrl = liveCheck?.ok || liveCheck?.finalOrigin
    ? liveCheck.url
    : upgradeSchemeForHttpsBackend(site.siteUrl, options.dataEndpoint);
  const resolvedSite: AuthSite =
    effectiveSiteUrl !== site.siteUrl ? { ...site, siteUrl: effectiveSiteUrl } : site;
  const reported = originOf(site.siteUrl);
  const final = originOf(effectiveSiteUrl);
  const originMismatch = reported && final && reported !== final ? { reported, final } : undefined;

  let originFindings: OriginFinding[] | undefined;
  if (options.originsBackend && !options.dryRun) {
    const appOrigins: AppOrigins = {
      preview: originOf(options.origins?.preview ?? null),
      site: final,
      dashboard: originOf(options.origins?.dashboard ?? null)
    };
    originFindings = await ensureAppOrigins(options.originsBackend, appOrigins);
  }

  const corsChecks = canVerify && final && (options.verifyCors ?? options.verifyLive !== false)
    ? await probeCorsPreflights(
      { data: options.dataEndpoint, auth: options.authEndpoint, storage: options.storageEndpoint },
      final,
      { fetchImpl: options.fetchImpl, signal: options.signal }
    )
    : undefined;

  return {
    site: resolvedSite,
    deploy,
    mode,
    ...(originFindings ? { origins: originFindings } : {}),
    ...(liveCheck ? { liveCheck } : {}),
    ...(originMismatch ? { originMismatch } : {}),
    ...(corsChecks ? { corsChecks } : {})
  };
}

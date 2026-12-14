import { existsSync } from 'node:fs';
import path from 'node:path';

import {
  type DeployProgress,
  deploySite,
  type DeploySiteResult,
  type GraphQLExecutor
} from '@constructive-io/site-deploy';

import { createGraphQLExecutor } from '../graphql';
import { ensureAppOrigins, type OriginFinding, type OriginsBackend } from '../origins/ensure-origins';
import { type AppOrigins, originOf } from '../origins/origins';
import { type AuthSite, ensureAuthSite } from './auth-site';
import { authSiteApi } from './auth-site-gql';
import { deploySiteByRoute, isBucketNotReconciledError, type PutRouteFile } from './route-upload';
import { makeSiteName, siteUrlFor } from './site-name';

export type DeployStaticAppOptions = {
  /** Static output directory (typically `<cwd>/packages/app/out`). */
  outDir: string;
  /** Tenant database id. */
  databaseId: string;
  /** Tenant database name. */
  databaseName: string;
  /** Tenant app data GraphQL endpoint (`api-<db>.<domain>/graphql`). */
  dataEndpoint: string;
  /** Tenant app owner bearer token (from `constructive app sign-in`). */
  ownerBearer: string;
  /** Project name used for initial site slug if no site is bound yet. */
  projectName?: string;
  /** Existing bound site, if any. */
  boundSite?: { siteName: string; siteUrl: string } | null;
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
  /** Progress callback from `@constructive-io/site-deploy`. */
  onProgress?: (event: DeployProgress) => void;
  /** Cancellation signal. */
  signal?: AbortSignal;
  /** Optional custom PUT implementation (used in tests or route-based fallback). */
  putRouteFile?: PutRouteFile;
};

export type LiveCheckResult = {
  url: string;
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
};

const SITE_RELEASE_CAPABILITY_QUERY = `
  query SiteReleaseCapabilities {
    __type(name: "SiteRelease") {
      fields { name }
    }
  }
`;

export async function supportsCasSiteReleases(api: GraphQLExecutor): Promise<boolean> {
  try {
    const data = (await api(SITE_RELEASE_CAPABILITY_QUERY, {})) as {
      __type?: { fields?: Array<{ name?: string }> | null } | null;
    };
    const fields = data.__type?.fields ?? [];
    return fields.some((field) => field?.name === 'commitId');
  } catch {
    return false;
  }
}

async function probeLiveSite(url: string, attempts = 5, gapMs = 1_200): Promise<LiveCheckResult> {
  let lastStatus: number | null = null;
  let lastError: string | undefined;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      lastStatus = res.status;
      if (res.ok) return { url, ok: true, status: res.status };
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (i + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, gapMs));
  }
  return { url, ok: false, status: lastStatus, error: lastError };
}

/**
 * Publishes a static build directory (`packages/app/out`) to Constructive static site hosting:
 *   1. Ensures a single auth-ready site via `ensureAuthSite` (removing any placeholder site).
 *   2. Uploads deduplicated content-addressed assets & publishes an immutable release via `@constructive-io/site-deploy`.
 *   3. Syncs CORS + storage `allowed_origins` for the deployed site origin if `originsBackend` is supplied.
 *   4. Probes the live site URL to verify HTTP 200 delivery.
 */
export async function deployStaticApp(options: DeployStaticAppOptions): Promise<DeployStaticAppResult> {
  const resolvedOut = path.resolve(options.outDir);
  if (!existsSync(resolvedOut)) {
    throw new Error(`Static build output directory does not exist: ${resolvedOut}. Run "pnpm build" first.`);
  }
  if (!existsSync(path.join(resolvedOut, 'index.html'))) {
    throw new Error(`Static build output is missing index.html at ${resolvedOut}. Run "pnpm build" and check your framework's static build output directory.`);
  }

  const siteApi = authSiteApi(options.dataEndpoint, options.ownerBearer, options.databaseId);
  const site = await ensureAuthSite(siteApi, {
    bound: options.boundSite ?? null,
    databaseName: options.databaseName,
    newSiteName: () => makeSiteName(options.projectName || options.databaseName),
    siteUrl: (hostname) => siteUrlFor(options.dataEndpoint, hostname)
  });

  const apiExecutor = createGraphQLExecutor(options.dataEndpoint, options.ownerBearer);
  const ignore = (logicalPath: string) =>
    logicalPath === '.well-known' || logicalPath.startsWith('.well-known/');

  const casSupported = await supportsCasSiteReleases(apiExecutor);
  let deploy: DeploySiteResult;
  const mode: DeployMode = casSupported ? 'cas' : 'route';

  if (casSupported) {
    const casDeadline = Date.now() + 90_000;
    for (;;) {
      try {
        deploy = await deploySite({
          api: apiExecutor,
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
        await new Promise((resolve) => setTimeout(resolve, 1_500));
      }
    }
  } else {
    if (options.preview) {
      throw new Error('Preview releases require CAS site releases (SiteRelease.commitId) on the target backend.');
    }
    deploy = await deploySiteByRoute({
      api: apiExecutor,
      siteId: site.siteId,
      outDir: resolvedOut,
      dryRun: options.dryRun,
      ignore,
      signal: options.signal,
      putFile: options.putRouteFile
    });
  }

  let originFindings: OriginFinding[] | undefined;
  if (options.originsBackend && !options.dryRun) {
    const appOrigins: AppOrigins = {
      preview: originOf(options.origins?.preview ?? null),
      site: originOf(site.siteUrl),
      dashboard: originOf(options.origins?.dashboard ?? null)
    };
    originFindings = await ensureAppOrigins(options.originsBackend, appOrigins);
  }

  const liveCheck =
    options.verifyLive !== false && !options.dryRun && options.publish !== false
      ? await probeLiveSite(site.siteUrl)
      : undefined;

  return {
    site,
    deploy,
    mode,
    ...(originFindings ? { origins: originFindings } : {}),
    ...(liveCheck ? { liveCheck } : {})
  };
}

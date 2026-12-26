import { originOf } from '../origins/origins';
import { type CorsPreflightResult, probeCorsPreflights } from './cors';
import { type LiveCheckResult, probeLiveSite } from './deploy-app';
import { type SignupCheckResult, smokeSignup } from './smoke-signup';

export { type CorsPreflightResult, probeCorsPreflight, probeCorsPreflights } from './cors';
export type { SignupCheckResult } from './smoke-signup';

type EndpointName = 'data' | 'auth' | 'storage';
type SmokeEndpoints = Partial<Record<EndpointName, string>>;

export type SmokeDeployedSiteOptions = {
  siteUrl: string;
  endpoints?: SmokeEndpoints;
  skipSignup?: boolean;
  email?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
};

export type SmokeDeployedSiteResult = {
  ok: boolean;
  requestedUrl: string;
  finalOrigin: string | null;
  liveCheck: LiveCheckResult;
  corsChecks: CorsPreflightResult[];
  signupCheck?: SignupCheckResult;
  failures: string[];
};

async function loadSiteEndpoints(origin: string, options: SmokeDeployedSiteOptions): Promise<SmokeEndpoints> {
  const url = new URL('/.well-known/constructive/config.json', origin).href;
  const timeout = AbortSignal.timeout(10_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const res = await (options.fetchImpl ?? fetch)(url, { signal });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${res.status}`);
    }
    const config = await res.json() as { targets?: Record<string, { endpoint?: unknown }> } | null;
    const endpoints: SmokeEndpoints = {};
    for (const [name, target] of [['data', 'app'], ['auth', 'auth'], ['storage', 'storage']] as const) {
      const endpoint = config?.targets?.[target]?.endpoint;
      if (endpoint === undefined) continue;
      if (typeof endpoint !== 'string' || !originOf(endpoint)) throw new Error(`Invalid ${target} endpoint URL`);
      endpoints[name] = endpoint;
    }
    return endpoints;
  } catch (err) {
    throw new Error(`GET ${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function describeCorsFailure(check: CorsPreflightResult): string {
  const header = 'Access-Control-Allow-Origin';
  const allow = check.allowOrigin === null
    ? `missing ${header}`
    : `${header}: ${JSON.stringify(check.allowOrigin)}` +
      (check.allowOrigin !== '*' && check.allowOrigin !== check.origin ? ' (origin mismatch)' : '');
  return `OPTIONS ${check.name} endpoint ${check.endpoint} from ${check.origin}: ` +
    (check.status === null ? `no HTTP response (${check.error ?? 'request failed'})` : `HTTP ${check.status}, ${allow}`);
}

export async function smokeDeployedSite(options: SmokeDeployedSiteOptions): Promise<SmokeDeployedSiteResult> {
  const requestedUrl = options.siteUrl;
  const liveCheck = await probeLiveSite(requestedUrl, options.signal, { fetchImpl: options.fetchImpl });
  const finalOrigin = liveCheck.finalOrigin ?? originOf(liveCheck.url);
  const failures: string[] = [];
  let corsChecks: CorsPreflightResult[] = [];
  let signupCheck: SignupCheckResult | undefined;

  if (!liveCheck.ok || !finalOrigin) {
    const status = liveCheck.status === null ? '' : `HTTP ${liveCheck.status}: `;
    failures.push(`GET ${requestedUrl}: ${status}${liveCheck.error ?? 'invalid site origin'}`);
  } else {
    try {
      const endpoints = options.endpoints ?? await loadSiteEndpoints(finalOrigin, options);
      corsChecks = await probeCorsPreflights(endpoints, finalOrigin, options);
      if (!corsChecks.length) failures.push(`No data, auth, or storage endpoints found for ${finalOrigin}`);
      failures.push(...corsChecks.filter((check) => !check.ok).map(describeCorsFailure));
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
    if (!options.skipSignup) {
      signupCheck = await smokeSignup(finalOrigin, options);
      if (signupCheck.ran && !signupCheck.ok) failures.push(`Signup at ${signupCheck.url}: ${signupCheck.error}`);
    }
  }

  return {
    ok: failures.length === 0,
    requestedUrl,
    finalOrigin,
    liveCheck,
    corsChecks,
    ...(signupCheck ? { signupCheck } : {}),
    failures
  };
}

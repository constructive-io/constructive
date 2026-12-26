import { BlockList, isIP } from 'node:net';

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

const loopbackAddresses = new BlockList();
loopbackAddresses.addSubnet('127.0.0.0', 8);
loopbackAddresses.addAddress('0.0.0.0');
loopbackAddresses.addAddress('::1', 'ipv6');

const privateAddresses = new BlockList();
privateAddresses.addSubnet('10.0.0.0', 8);
privateAddresses.addSubnet('172.16.0.0', 12);
privateAddresses.addSubnet('192.168.0.0', 16);
privateAddresses.addSubnet('169.254.0.0', 16);
privateAddresses.addSubnet('fc00::', 7, 'ipv6');
privateAddresses.addSubnet('fe80::', 10, 'ipv6');
privateAddresses.addAddress('::', 'ipv6');

function matchesAddress(hostname: string, addresses: BlockList): boolean {
  const host = hostname.replace(/^\[|\]$/g, '');
  const version = isIP(host);
  return version !== 0 && addresses.check(host, version === 6 ? 'ipv6' : 'ipv4');
}

function isLoopback(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '');
  return host === 'localhost' || host.endsWith('.localhost') || matchesAddress(host, loopbackAddresses);
}

async function loadSiteEndpoints(origin: string, options: SmokeDeployedSiteOptions): Promise<SmokeEndpoints> {
  const url = new URL('/.well-known/constructive/config.json', origin).href;
  const timeout = AbortSignal.timeout(10_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const res = await (options.fetchImpl ?? fetch)(url, { redirect: 'manual', signal });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${res.status}`);
    }
    const config = await res.json() as { targets?: Record<string, { endpoint?: unknown }> } | null;
    const endpoints: SmokeEndpoints = {};
    const localSite = isLoopback(new URL(origin).hostname);
    for (const [name, target] of [['data', 'app'], ['auth', 'auth'], ['storage', 'storage']] as const) {
      const endpoint = config?.targets?.[target]?.endpoint;
      if (endpoint === undefined) continue;
      const endpointOrigin = typeof endpoint === 'string' ? originOf(endpoint) : null;
      if (typeof endpoint !== 'string' || !endpointOrigin) throw new Error(`Invalid ${target} endpoint URL`);
      const { hostname } = new URL(endpoint);
      if (endpointOrigin !== origin && !localSite && (isLoopback(hostname) || matchesAddress(hostname, privateAddresses))) {
        throw new Error(`The ${target} endpoint URL points to a local or private address (${hostname})`);
      }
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
    (check.status === null
      ? `no HTTP response (${check.error ?? 'request failed'})`
      : `HTTP ${check.status}, ${allow}${check.error ? `; ${check.error}` : ''}`);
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
    let endpoints = options.endpoints;
    try {
      endpoints ??= await loadSiteEndpoints(finalOrigin, options);
      corsChecks = await probeCorsPreflights(endpoints, finalOrigin, options);
      if (!corsChecks.length) failures.push(`No data, auth, or storage endpoints found for ${finalOrigin}`);
      failures.push(...corsChecks.filter((check) => !check.ok).map(describeCorsFailure));
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
    if (endpoints && !options.skipSignup) {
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

import { originOf } from '../origins/origins';

export type CorsPreflightResult = {
  name: string;
  endpoint: string;
  origin: string;
  ok: boolean;
  status: number | null;
  allowOrigin: string | null;
  error?: string;
};

type ProbeOptions = { fetchImpl?: typeof fetch; signal?: AbortSignal };

function allows(value: string | null, required: string[]): boolean {
  const tokens = new Set(value?.split(',').map((token) => token.trim().toLowerCase()));
  return tokens.has('*') || required.every((token) => tokens.has(token));
}

export async function probeCorsPreflight(
  name: string,
  endpoint: string,
  origin: string,
  options: ProbeOptions = {}
): Promise<CorsPreflightResult> {
  const timeout = AbortSignal.timeout(10_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const res = await (options.fetchImpl ?? fetch)(endpoint, {
      method: 'OPTIONS',
      redirect: 'manual',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, authorization'
      },
      signal
    });
    const allowOrigin = res.headers.get('access-control-allow-origin');
    const denied: string[] = [];
    if (res.ok && (allowOrigin === '*' || allowOrigin === origin)) {
      if (!allows(res.headers.get('access-control-allow-methods'), ['post'])) {
        denied.push('Access-Control-Allow-Methods must allow POST');
      }
      if (!allows(res.headers.get('access-control-allow-headers'), ['content-type', 'authorization'])) {
        denied.push('Access-Control-Allow-Headers must allow content-type and authorization');
      }
    }
    await res.body?.cancel().catch(() => {});
    return {
      name, endpoint, origin, status: res.status, allowOrigin,
      ok: res.ok && (allowOrigin === '*' || allowOrigin === origin) && !denied.length,
      ...(denied.length ? { error: denied.join('; ') } : {})
    };
  } catch (err) {
    return {
      name, endpoint, origin, ok: false, status: null, allowOrigin: null,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export function probeCorsPreflights(
  endpoints: Record<string, string | undefined>,
  origin: string,
  options?: ProbeOptions
): Promise<CorsPreflightResult[]> {
  return Promise.all(Object.entries(endpoints).flatMap(([name, endpoint]): Array<CorsPreflightResult | Promise<CorsPreflightResult>> => {
    if (!endpoint) return [];
    if (originOf(endpoint) === origin) {
      return [{ name, endpoint, origin, ok: true, status: null, allowOrigin: origin }];
    }
    return [probeCorsPreflight(name, endpoint, origin, options)];
  }));
}

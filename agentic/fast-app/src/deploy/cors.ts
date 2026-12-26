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
    await res.body?.cancel().catch(() => {});
    return {
      name, endpoint, origin, status: res.status, allowOrigin,
      ok: res.ok && (allowOrigin === '*' || allowOrigin === origin)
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
  return Promise.all(Object.entries(endpoints).flatMap(([name, endpoint]) =>
    endpoint ? [probeCorsPreflight(name, endpoint, origin, options)] : []
  ));
}

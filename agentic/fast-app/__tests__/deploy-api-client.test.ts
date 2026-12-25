import { createDeployApiClient } from '../src/graphql';

const RELEASES = { first: 1, select: { id: true } } as const;

describe('createDeployApiClient', () => {
  it('sends requests with the bearer and returns the typed answer', async () => {
    const calls: { url: string; headers: Headers }[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response(JSON.stringify({ data: { siteReleases: { nodes: [{ id: 'r1' }] } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }) as typeof fetch;
    const client = createDeployApiClient('http://data.test/graphql', 'owner-token', { fetch: fetchFn });

    const result = await client.siteRelease.findMany(RELEASES).unwrap();

    expect(result.siteReleases.nodes).toEqual([{ id: 'r1' }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://data.test/graphql');
    expect(calls[0].headers.get('authorization')).toBe('Bearer owner-token');
  });

  it('ends a stalled request when the deploy is cancelled', async () => {
    let seen: AbortSignal | undefined;
    // A backend that never answers and ignores the abort.
    const fetchFn = ((_input: RequestInfo | URL, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    }) as typeof fetch;
    const controller = new AbortController();
    const client = createDeployApiClient('http://data.test/graphql', undefined, {
      fetch: fetchFn,
      signal: controller.signal
    });

    const pending = client.siteRelease.findMany(RELEASES).unwrap();
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();

    await expect(pending).rejects.toThrow();
    expect(seen?.aborted).toBe(true);
  });

  it('does not send a request once the deploy is already cancelled', async () => {
    const fetchFn = jest.fn() as unknown as typeof fetch;
    const controller = new AbortController();
    controller.abort();
    const client = createDeployApiClient('http://data.test/graphql', undefined, {
      fetch: fetchFn,
      signal: controller.signal
    });

    await expect(client.siteRelease.findMany(RELEASES).unwrap()).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

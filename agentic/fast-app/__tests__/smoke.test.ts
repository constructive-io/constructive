import { probeCorsPreflight, probeCorsPreflights, smokeDeployedSite } from '../src/deploy/smoke';
import { findChromiumPath } from '../src/headless/chromium';

jest.mock('../src/headless/chromium', () => ({ findChromiumPath: jest.fn() }));

const requestedUrl = 'https://site.example.test';
const finalOrigin = 'https://custom.example.test';
const data = 'https://api.example.test/query';
const auth = 'https://auth.example.test/query';
const storage = 'https://storage.example.test/query';
const fakeFetch = () => jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();

function liveResponse() {
  const res = new Response('<h1>Deployed site</h1>');
  Object.defineProperty(res, 'url', { value: `${finalOrigin}/welcome` });
  return res;
}

function preflightResponse(status: number, allowOrigin?: string) {
  return new Response(null, { status, headers: allowOrigin ? {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, post',
    'Access-Control-Allow-Headers': 'Content-Type, AUTHORIZATION'
  } : {} });
}

describe('CORS preflights', () => {
  it.each([
    [200, finalOrigin, true],
    [204, '*', true],
    [405, undefined, false],
    [405, finalOrigin, false],
    [200, 'https://other.example.test', false],
    [200, undefined, false],
    [302, finalOrigin, false]
  ])('checks HTTP %i with Access-Control-Allow-Origin %s', async (status, allowOrigin, ok) => {
    const fetchImpl = fakeFetch().mockResolvedValue(preflightResponse(status, allowOrigin));
    await expect(probeCorsPreflight('data', data, finalOrigin, { fetchImpl })).resolves.toEqual({
      name: 'data', endpoint: data, origin: finalOrigin, status, ok, allowOrigin: allowOrigin ?? null
    });
    expect(fetchImpl).toHaveBeenCalledWith(data, expect.objectContaining({
      method: 'OPTIONS',
      redirect: 'manual',
      headers: {
        Origin: finalOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, authorization'
      }
    }));
  });

  it('reports a transport error and skips undefined endpoints', async () => {
    const fetchImpl = fakeFetch().mockRejectedValue(new Error('connection closed'));
    await expect(probeCorsPreflights({ data, auth: undefined }, finalOrigin, { fetchImpl })).resolves.toEqual([
      { name: 'data', endpoint: data, origin: finalOrigin, ok: false, status: null, allowOrigin: null, error: 'connection closed' }
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['', 'Content-Type, Authorization', undefined],
    ['GET', 'Content-Type, Authorization', undefined],
    ['*', '', 'Access-Control-Allow-Headers'],
    ['*', 'content-type', 'Access-Control-Allow-Headers'],
    ['*', '*', undefined]
  ])('checks allowed methods %s and headers %s', async (methods, headers, denied) => {
    const response = preflightResponse(204, finalOrigin);
    for (const [name, value] of [['Access-Control-Allow-Methods', methods], ['Access-Control-Allow-Headers', headers]]) {
      if (value) response.headers.set(name, value);
      else response.headers.delete(name);
    }
    const fetchImpl = fakeFetch().mockResolvedValue(response);
    const result = await probeCorsPreflight('data', data, finalOrigin, { fetchImpl });
    expect(result.ok).toBe(!denied);
    if (denied) expect(result.error).toContain(denied);
  });

  it('skips preflight for same-origin endpoints', async () => {
    const fetchImpl = fakeFetch();
    const endpoint = `${finalOrigin}/query`;
    await expect(probeCorsPreflights({ data: endpoint }, finalOrigin, { fetchImpl })).resolves.toEqual([
      { name: 'data', endpoint, origin: finalOrigin, ok: true, status: null, allowOrigin: finalOrigin }
    ]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('deployed site smoke', () => {
  it('discovers the gateway EndpointContext at the final origin', async () => {
    const configUrl = `${finalOrigin}/.well-known/constructive/config.json`;
    const fetchImpl = fakeFetch().mockResolvedValueOnce(liveResponse()).mockResolvedValueOnce(Response.json({
      name: 'demo',
      endpoint: data,
      targets: { app: { endpoint: data }, auth: { endpoint: auth }, storage: { endpoint: storage } }
    })).mockImplementation(async () => preflightResponse(204, finalOrigin));
    const result = await smokeDeployedSite({ siteUrl: requestedUrl, skipSignup: true, fetchImpl });
    expect(result).toMatchObject({
      ok: true, requestedUrl, finalOrigin, failures: [],
      liveCheck: { ok: true, url: finalOrigin, finalOrigin },
      corsChecks: [{ name: 'data', endpoint: data }, { name: 'auth', endpoint: auth }, { name: 'storage', endpoint: storage }]
    });
    expect(result.signupCheck).toBeUndefined();
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([requestedUrl, configUrl, data, auth, storage]);
  });

  it('reports a failed preflight and skips signup when Chromium is not installed', async () => {
    jest.mocked(findChromiumPath).mockReturnValue(null);
    const fetchImpl = fakeFetch().mockResolvedValueOnce(liveResponse()).mockResolvedValueOnce(preflightResponse(405));
    const result = await smokeDeployedSite({ siteUrl: requestedUrl, endpoints: { auth }, fetchImpl });
    expect(result).toMatchObject({
      ok: false,
      signupCheck: { ran: false, ok: true, skippedReason: 'chromium-not-found' },
      failures: [expect.stringContaining(`OPTIONS auth endpoint ${auth} from ${finalOrigin}: HTTP 405, missing Access-Control-Allow-Origin`)]
    });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([requestedUrl, auth]);
  });

  it('does not report success when no app endpoints are available', async () => {
    const fetchImpl = fakeFetch().mockResolvedValueOnce(liveResponse()).mockResolvedValueOnce(Response.json({ targets: {} }));
    const result = await smokeDeployedSite({ siteUrl: requestedUrl, skipSignup: true, fetchImpl });
    expect(result).toMatchObject({ ok: false, corsChecks: [], failures: [`No data, auth, or storage endpoints found for ${finalOrigin}`] });
  });

  it('reports the gateway config request when it cannot be loaded', async () => {
    const fetchImpl = fakeFetch().mockResolvedValueOnce(liveResponse()).mockResolvedValueOnce(new Response(null, { status: 404 }));
    const result = await smokeDeployedSite({ siteUrl: requestedUrl, skipSignup: true, fetchImpl });
    expect(result.failures).toEqual([`GET ${finalOrigin}/.well-known/constructive/config.json: HTTP 404`]);
  });

  it.each([
    'http://localhost/query', 'http://app.localhost./query', 'http://127.3.4.5/query',
    'http://0.0.0.0/query', 'http://[::1]/query', 'http://169.254.1.2/query',
    'http://[fe80::1]/query', 'http://10.0.0.1/query', 'http://172.31.0.1/query',
    'http://192.168.0.1/query', 'http://[fc00::1]/query', 'http://[fd12::1]/query',
    'http://[::ffff:127.0.0.1]/query', 'ftp://api.example.test/query'
  ])('rejects the discovered endpoint %s for a public deployment', async (endpoint) => {
    const fetchImpl = fakeFetch().mockResolvedValueOnce(liveResponse())
      .mockResolvedValueOnce(Response.json({ targets: { app: { endpoint } } }));
    const result = await smokeDeployedSite({ siteUrl: requestedUrl, fetchImpl });
    expect(result).toMatchObject({ ok: false, corsChecks: [], failures: [expect.stringContaining('app endpoint URL')] });
    expect(result.signupCheck).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('supports discovered local endpoints for a loopback deployment', async () => {
    const siteUrl = 'http://localhost:3000';
    const endpoint = 'http://127.0.0.1:5000/query';
    const fetchImpl = fakeFetch().mockResolvedValueOnce(new Response('<h1>Local</h1>'))
      .mockResolvedValueOnce(Response.json({ targets: { app: { endpoint } } }))
      .mockResolvedValueOnce(preflightResponse(204, siteUrl));
    const result = await smokeDeployedSite({ siteUrl, skipSignup: true, fetchImpl });
    expect(result).toMatchObject({ ok: true, corsChecks: [{ endpoint, ok: true }] });
  });

  it.each([false, true])('allows private-IP endpoints only on the same origin for a private-IP deployment (cross-origin = %s)', async (crossOrigin) => {
    const siteUrl = 'http://192.168.0.1:3000';
    const endpoint = crossOrigin ? 'http://192.168.0.1:5000/query' : `${siteUrl}/query`;
    const fetchImpl = fakeFetch().mockResolvedValueOnce(new Response('<h1>Private site</h1>'))
      .mockResolvedValueOnce(Response.json({ targets: { app: { endpoint } } }));
    const result = await smokeDeployedSite({ siteUrl, skipSignup: true, fetchImpl });
    if (crossOrigin) {
      expect(result).toMatchObject({ ok: false, corsChecks: [], failures: [expect.stringContaining('local or private address')] });
    } else {
      expect(result).toMatchObject({ ok: true, corsChecks: [{ endpoint, ok: true, status: null }] });
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

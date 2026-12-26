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
  return new Response(null, { status, headers: allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin } : {} });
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
});

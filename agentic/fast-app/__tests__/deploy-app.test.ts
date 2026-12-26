import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { deploySite } from '@constructive-io/site-deploy';

import type { AuthSite } from '../src/deploy/auth-site';
import { ensureAuthSite } from '../src/deploy/auth-site';
import { deployStaticApp } from '../src/deploy/deploy-app';
import { createSiteDeployClients } from '../src/graphql';
import type { OriginsBackend } from '../src/origins/ensure-origins';

jest.mock('@constructive-io/site-deploy', () => ({ deploySite: jest.fn() }));
jest.mock('../src/deploy/auth-site-gql', () => ({ authSiteApi: jest.fn() }));
jest.mock('../src/deploy/auth-site', () => ({
  ensureAuthSite: jest.fn(async (): Promise<AuthSite> => ({
    siteId: 'site-1',
    siteName: 'demo',
    siteUrl: 'https://demo.example.test',
    changes: [],
    extraSites: []
  }))
}));
jest.mock('../src/graphql', () => ({
  createSiteDeployClients: jest.fn(() => ({
    api: { siteRelease: { findMany: () => ({ unwrap: async () => ({ siteReleases: { nodes: [] as unknown[] } }) }) } },
    storage: {}
  }))
}));

describe('deployStaticApp live verification', () => {
  let outDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    outDir = mkdtempSync(path.join(os.tmpdir(), 'fast-app-deploy-'));
    writeFileSync(path.join(outDir, 'index.html'), '<h1>Demo</h1>');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(outDir, { recursive: true, force: true });
  });

  it.each([
    { published: true, unchanged: false, verify: true },
    { published: false, unchanged: true, verify: true },
    { published: false, unchanged: false, verify: false }
  ])('only verifies an activated or unchanged release (%o)', async ({ published, unchanged, verify }) => {
    jest.mocked(deploySite).mockResolvedValueOnce({
      commitId: 'commit-1',
      storeId: 'store-1',
      releaseId: 'release-1',
      manifest: { files: {}, file_count: 0, total_bytes: 0 },
      files: 0,
      uploaded: 0,
      skipped: 0,
      bytesUploaded: 0,
      published,
      previewUrl: null,
      unchanged
    });
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      init?.method === 'OPTIONS'
        ? new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type, authorization' } })
        : new Response('<h1>Demo</h1>')
    );

    const result = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'https://api.example.test/graphql',
      storageEndpoint: 'https://uploads.example.test/tickets',
      ownerBearer: 'test'
    });

    const clients = jest.mocked(createSiteDeployClients);
    expect(clients.mock.calls).toEqual([[{
      dataEndpoint: 'https://api.example.test/graphql',
      storageEndpoint: 'https://uploads.example.test/tickets',
      bearer: 'test',
      signal: undefined
    }]]);
    expect(deploySite).toHaveBeenCalledWith(expect.objectContaining({
      api: clients.mock.results[0].value.api,
      uploadApi: clients.mock.results[0].value.storage
    }));
    expect(fetch).toHaveBeenCalledTimes(verify ? 3 : 0);
    expect(result.liveCheck).toEqual(verify ? { url: 'https://demo.example.test', ok: true, status: 200 } : undefined);
    expect(result.corsChecks?.map(({ ok }) => ok)).toEqual(verify ? [true, true] : undefined);
  });

  function makeOriginsBackend() {
    const writtenApi: string[][] = [];
    const writtenStorage: string[][] = [];
    const backend: OriginsBackend = {
      corsRow: async () => ({ id: 'cors-1', allowedOrigins: [] }),
      updateCorsRow: async (_id, origins) => {
        writtenApi.push(origins);
      },
      createCorsRow: async (origins) => {
        writtenApi.push(origins);
      },
      storageModules: async () => [{ id: 'storage-1', scope: 'app', allowedOrigins: [] }],
      setStorageOrigins: async (_id, origins) => {
        writtenStorage.push(origins);
      },
      refreshServer: async () => ({ status: 'refreshed' })
    };
    return { backend, writtenApi, writtenStorage };
  }

  function mockPublishedDeploy() {
    jest.mocked(deploySite).mockResolvedValueOnce({
      commitId: 'commit-1',
      storeId: 'store-1',
      releaseId: 'release-1',
      manifest: { files: {}, file_count: 0, total_bytes: 0 },
      files: 0,
      uploaded: 0,
      skipped: 0,
      bytesUploaded: 0,
      published: true,
      previewUrl: null,
      unchanged: false
    });
  }

  it('upgrades http:// site origin to https:// in siteUrl and allowed_origins when live check redirects to HTTPS (constructive-planning#2753 2.4)', async () => {
    jest.mocked(ensureAuthSite).mockResolvedValueOnce({
      siteId: 'site-1',
      siteName: 'demo',
      siteUrl: 'http://demo.example.test',
      changes: [],
      extraSites: []
    });
    mockPublishedDeploy();
    const redirected = new Response('<h1>Demo</h1>', { status: 200 });
    Object.defineProperty(redirected, 'url', { value: 'https://demo.example.test/' });
    jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(redirected)
      .mockImplementation(async () => new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type, authorization' } }));
    const { backend, writtenApi, writtenStorage } = makeOriginsBackend();

    const result = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'https://api.example.test/graphql',
      storageEndpoint: 'https://uploads.example.test/tickets',
      ownerBearer: 'test',
      originsBackend: backend
    });

    expect(result.site.siteUrl).toBe('https://demo.example.test');
    expect(result.liveCheck).toEqual({ url: 'https://demo.example.test', finalOrigin: 'https://demo.example.test', ok: true, status: 200 });
    expect(writtenApi).toEqual([['https://demo.example.test']]);
    expect(writtenStorage).toEqual([['https://demo.example.test']]);
  });

  it('upgrades non-local portless http:// site origin to https:// when verifyLive is false against an HTTPS backend', async () => {
    jest.mocked(ensureAuthSite).mockResolvedValueOnce({
      siteId: 'site-1',
      siteName: 'demo',
      siteUrl: 'http://demo.example.test',
      changes: [],
      extraSites: []
    });
    mockPublishedDeploy();
    const { backend, writtenApi, writtenStorage } = makeOriginsBackend();

    const result = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'https://api.example.test/graphql',
      storageEndpoint: 'https://uploads.example.test/tickets',
      ownerBearer: 'test',
      verifyLive: false,
      originsBackend: backend
    });

    expect(result.site.siteUrl).toBe('https://demo.example.test');
    expect(writtenApi).toEqual([['https://demo.example.test']]);
    expect(writtenStorage).toEqual([['https://demo.example.test']]);
  });

  it('keeps http:// for loopback local development and verified non-TLS sites', async () => {
    jest.mocked(ensureAuthSite).mockResolvedValueOnce({
      siteId: 'site-1',
      siteName: 'demo',
      siteUrl: 'http://demo.localhost:5555',
      changes: [],
      extraSites: []
    });
    mockPublishedDeploy();
    const { backend, writtenApi } = makeOriginsBackend();

    const localResult = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'http://api.localhost:5555/graphql',
      storageEndpoint: 'http://uploads.localhost:5555/tickets',
      ownerBearer: 'test',
      verifyLive: false,
      originsBackend: backend
    });

    expect(localResult.site.siteUrl).toBe('http://demo.localhost:5555');
    expect(writtenApi).toEqual([['http://demo.localhost:5555']]);

    jest.mocked(ensureAuthSite).mockResolvedValueOnce({
      siteId: 'site-2',
      siteName: 'staging',
      siteUrl: 'http://staging.internal',
      changes: [],
      extraSites: []
    });
    mockPublishedDeploy();
    const plainHttp = new Response('<h1>Staging</h1>', { status: 200 });
    Object.defineProperty(plainHttp, 'url', { value: 'http://staging.internal/' });
    jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(plainHttp)
      .mockImplementation(async () => new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type, authorization' } }));
    const stagingOrigins = makeOriginsBackend();

    const stagingResult = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'https://api.example.test/graphql',
      storageEndpoint: 'https://uploads.example.test/tickets',
      ownerBearer: 'test',
      originsBackend: stagingOrigins.backend
    });

    expect(stagingResult.site.siteUrl).toBe('http://staging.internal');
    expect(stagingOrigins.writtenApi).toEqual([['http://staging.internal']]);
  });

  it('syncs an off-host final origin before probing data, auth and storage, including refused endpoints', async () => {
    mockPublishedDeploy();
    const finalOrigin = 'https://custom.example.test';
    const redirected = new Response('<h1>Demo</h1>');
    Object.defineProperty(redirected, 'url', { value: `${finalOrigin}/welcome` });
    const { backend, writtenApi, writtenStorage } = makeOriginsBackend();
    const storageEndpoint = 'https://uploads.example.test/tickets';
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValueOnce(redirected).mockImplementation(async (url, init) => {
      expect(writtenApi).toEqual([[finalOrigin]]);
      expect(writtenStorage).toEqual([[finalOrigin]]);
      expect(init).toMatchObject({ method: 'OPTIONS', headers: { Origin: finalOrigin } });
      return url === storageEndpoint
        ? new Response(null, { status: 405 })
        : new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': finalOrigin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type, authorization' } });
    });
    const result = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'https://api.example.test/graphql',
      authEndpoint: 'https://auth.example.test/graphql',
      storageEndpoint,
      ownerBearer: 'test',
      originsBackend: backend,
      fetchImpl
    });
    expect(result.site.siteUrl).toBe(finalOrigin);
    expect(result.originMismatch).toEqual({ reported: 'https://demo.example.test', final: finalOrigin });
    expect(result.corsChecks).toMatchObject([
      { name: 'data', origin: finalOrigin, ok: true, status: 204 },
      { name: 'auth', origin: finalOrigin, ok: true, status: 204 },
      { name: 'storage', origin: finalOrigin, ok: false, status: 405, allowOrigin: null }
    ]);
  });
});

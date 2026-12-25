import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { deploySite } from '@constructive-io/site-deploy';

import type { AuthSite } from '../src/deploy/auth-site';
import { deployStaticApp } from '../src/deploy/deploy-app';

jest.mock('@constructive-io/site-deploy', () => ({ deploySite: jest.fn() }));
jest.mock('../src/deploy/auth-site-gql', () => ({ authSiteApi: jest.fn() }));
jest.mock('../src/deploy/auth-site', () => ({
  ensureAuthSite: async (): Promise<AuthSite> => ({
    siteId: 'site-1',
    siteName: 'demo',
    siteUrl: 'https://demo.example.test',
    changes: [],
    extraSites: []
  })
}));
jest.mock('../src/graphql', () => ({
  createDeployApiClient: () =>
    jest.requireActual('./mock-api-client').mockApiClient(() => ({ data: { siteReleases: { nodes: [] as unknown[] } } }))
}));

describe('deployStaticApp live verification', () => {
  let outDir: string;

  beforeEach(() => {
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
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<h1>Demo</h1>'));

    const result = await deployStaticApp({
      outDir,
      databaseId: 'db-1',
      databaseName: 'demo',
      dataEndpoint: 'https://api.example.test/graphql',
      ownerBearer: 'test'
    });

    // The CAS deploy is handed the generated api client, not a raw executor.
    const { api } = jest.mocked(deploySite).mock.calls.at(-1)![0];
    expect(typeof api.siteRelease.findMany).toBe('function');
    expect(typeof api.mutation.uploadSiteFiles).toBe('function');
    expect(result.mode).toBe('cas');
    expect(fetch).toHaveBeenCalledTimes(verify ? 1 : 0);
    expect(result.liveCheck).toEqual(verify ? { url: 'https://demo.example.test', ok: true, status: 200 } : undefined);
  });
});

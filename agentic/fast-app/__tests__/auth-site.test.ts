import { type AuthSiteApi, ensureAuthSite, type SiteRow } from '../src/deploy/auth-site';

const account: SiteRow = {
  id: 'account-1',
  name: 'demo',
  isLocked: true,
  bucketId: null,
  origin: 'https://demo.example.test'
};
const app: SiteRow = {
  id: 'app-1',
  name: 'demo-ab12',
  isLocked: false,
  bucketId: 'bucket-1',
  origin: 'https://demo-ab12.example.test'
};

function fakeApi(sites: SiteRow[]) {
  const provisionSite = jest.fn<ReturnType<AuthSiteApi['provisionSite']>, [string]>(async () => ({
    siteId: 'new-1',
    origin: 'https://demo-new.example.test'
  }));
  return { listSites: async () => sites, provisionSite };
}

const input = { bound: null as { siteId: string } | null, newSiteName: () => 'demo-new' };

describe('ensureAuthSite', () => {
  it.each([
    ['the locked account site', account],
    ['a locked site that has a bucket', { ...account, bucketId: 'bucket-9' }],
    ['an unlocked site without a bucket', { ...account, isLocked: false }]
  ])('provisions an app site when the database only has %s', async (_label, site) => {
    const api = fakeApi([site]);
    await expect(ensureAuthSite(api, input)).resolves.toEqual({
      siteId: 'new-1',
      siteName: 'demo-new',
      siteUrl: 'https://demo-new.example.test',
      changes: ['provisioned the site demo-new'],
      extraSites: []
    });
    expect(api.provisionSite).toHaveBeenCalledWith('demo-new');
  });

  it('ignores a binding that names the locked account site', async () => {
    const api = fakeApi([account]);
    const site = await ensureAuthSite(api, { ...input, bound: { siteId: account.id } });
    expect(site.siteId).toBe('new-1');
  });

  it("provisions instead of taking over another app's site when the bound site is gone", async () => {
    const api = fakeApi([account, app]);
    const site = await ensureAuthSite(api, { ...input, bound: { siteId: 'app-deleted' } });
    expect(site).toMatchObject({ siteId: 'new-1', extraSites: [app.name] });
  });

  it('reuses the app site beside the locked account site', async () => {
    const api = fakeApi([account, app]);
    const site = await ensureAuthSite(api, input);
    expect(site).toMatchObject({ siteId: app.id, siteUrl: app.origin, changes: [], extraSites: [] });
    expect(api.provisionSite).not.toHaveBeenCalled();
  });

  it('keeps deploying to the bound site after it is renamed', async () => {
    const api = fakeApi([account, { ...app, name: 'renamed' }]);
    const site = await ensureAuthSite(api, { ...input, bound: { siteId: app.id } });
    expect(site).toMatchObject({ siteId: app.id, siteName: 'renamed' });
    expect(api.provisionSite).not.toHaveBeenCalled();
  });

  it('deploys to the bound app site among several and refuses to guess without a binding', async () => {
    const other = { ...app, id: 'app-2', name: 'demo-cd34' };
    const api = fakeApi([account, app, other]);
    const site = await ensureAuthSite(api, { ...input, bound: { siteId: other.id } });
    expect(site).toMatchObject({ siteId: other.id, extraSites: [app.name] });
    await expect(ensureAuthSite(api, input)).rejects.toThrow('several app sites (demo-ab12, demo-cd34)');
    expect(api.provisionSite).not.toHaveBeenCalled();
  });
});

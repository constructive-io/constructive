import { createApiClient, runOrm } from '../graphql';
import type { AuthSiteApi, SiteRow } from './auth-site';
import { fetchSiteOrigin, provisionStaticSite } from './site-gql';

export function authSiteApi(endpoint: string, bearer: string): AuthSiteApi {
  const db = createApiClient(endpoint, bearer);

  const listSites = async (): Promise<SiteRow[]> => {
    const sites = await runOrm(
      db.site.findMany({
        select: {
          id: true,
          name: true,
          isLocked: true,
          bucketId: true
        }
      })
    );
    const nodes = sites.sites?.nodes ?? [];
    const origins = await Promise.all(
      nodes.map((site) => fetchSiteOrigin({ endpoint, bearer, siteId: site.id }))
    );
    return nodes.map((site, i) => ({
      id: site.id,
      name: site.name,
      isLocked: site.isLocked,
      bucketId: site.bucketId ?? null,
      origin: origins[i]
    }));
  };

  return {
    listSites,
    async provisionSite(name) {
      const { siteId, origin } = await provisionStaticSite({ endpoint, bearer, name, label: name });
      return { siteId, origin };
    }
  };
}

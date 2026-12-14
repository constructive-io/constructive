import { createApiClient, runOrm } from '../graphql';
import type { AuthSiteApi, SiteRow } from './auth-site';
import { provisionStaticSite } from './site-gql';

export function authSiteApi(endpoint: string, bearer: string, databaseId: string): AuthSiteApi {
  const db = createApiClient(endpoint, bearer);

  const listSites = async (): Promise<SiteRow[]> => {
    const [sites, routes] = await Promise.all([
      runOrm(
        db.site.findMany({
          select: {
            id: true,
            name: true,
            isPublished: true,
            bucketId: true,
            siteMetadatum: { select: { id: true, canonicalUrl: true } }
          }
        })
      ),
      runOrm(
        db.route.findMany({
          where: { targetSiteId: { isNull: false } },
          select: { targetSiteId: true, domain: { select: { hostname: true } } }
        })
      )
    ]);
    const hostnames = new Map<string, string[]>();
    for (const route of routes.routes?.nodes ?? []) {
      const hostname = route.domain?.hostname;
      if (!hostname || !route.targetSiteId) continue;
      hostnames.set(route.targetSiteId, [...(hostnames.get(route.targetSiteId) ?? []), hostname]);
    }
    return (sites.sites?.nodes ?? []).map((site) => ({
      id: site.id,
      name: site.name,
      isPublished: site.isPublished === true,
      hasBucket: site.bucketId !== null,
      metadata: site.siteMetadatum,
      hostnames: [...new Set(hostnames.get(site.id) ?? [])]
    }));
  };

  return {
    listSites,
    async provisionSite(name) {
      return provisionStaticSite({ endpoint, bearer, name, label: name });
    },
    async createCanonicalUrl(siteId, canonicalUrl) {
      await runOrm(
        db.siteMetadatum.create({
          data: { siteId, databaseId, canonicalUrl },
          select: { id: true }
        })
      );
    },
    async updateCanonicalUrl(metadataId, canonicalUrl) {
      await runOrm(
        db.siteMetadatum.update({
          where: { id: metadataId },
          data: { canonicalUrl },
          select: { id: true }
        })
      );
    },
    async deleteSite(siteId) {
      await runOrm(db.site.delete({ where: { id: siteId }, select: { id: true } }));
    }
  };
}

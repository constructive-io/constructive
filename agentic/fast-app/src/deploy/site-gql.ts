import { createApiClient, runOrm } from '../graphql';

export async function fetchSiteOrigin({
  endpoint,
  bearer,
  siteId
}: {
  endpoint: string;
  bearer: string;
  siteId: string;
}): Promise<string | null> {
  const client = createApiClient(endpoint, bearer);
  const data = await runOrm(client.query.sitesSiteOrigin({ targetSiteId: siteId }));
  return data.sitesSiteOrigin ?? null;
}

export async function provisionStaticSite({
  endpoint,
  bearer,
  name,
  label
}: {
  endpoint: string;
  bearer: string;
  name: string;
  label: string;
}): Promise<{ siteId: string; hostname: string; origin: string }> {
  const client = createApiClient(endpoint, bearer);
  const data = await runOrm(
    client.mutation.sitesProvisionStaticSite(
      { input: { name, label, siteConfig: { index_document: 'index.html', clean_urls: true } } },
      {
        select: {
          result: {
            select: { id: true, targetSiteId: true, domain: { select: { hostname: true } } }
          }
        }
      }
    )
  );
  const route = data.sitesProvisionStaticSite?.result as
    | {
        id?: string | null;
        targetSiteId?: string | null;
        domain?: { hostname?: string | null } | null;
      }
    | null
    | undefined;
  if (!route?.id) throw new Error('provision_static_site returned no site.');
  const hostname = route.domain?.hostname;
  if (!hostname) throw new Error('The backend assigned no hostname to the site.');
  if (!route.targetSiteId) throw new Error('provision_static_site returned no route to the site.');
  const origin = await fetchSiteOrigin({ endpoint, bearer, siteId: route.targetSiteId });
  if (!origin) {
    throw new Error(`The backend returned no origin for provisioned site ${name}.`);
  }
  return { siteId: route.targetSiteId, hostname, origin };
}

export async function fetchSiteId({
  endpoint,
  bearer,
  name
}: {
  endpoint: string;
  bearer: string;
  name: string;
}): Promise<string> {
  const client = createApiClient(endpoint, bearer);
  const data = await runOrm(
    client.site.findFirst({
      where: { name: { equalTo: name } },
      select: { id: true }
    })
  );
  const id = data.site?.id;
  if (!id) throw new Error(`The site ${name} was not found in the app's database.`);
  return id;
}

export type SiteWebConfigRow = {
  id: string;
  cleanUrls: boolean | null;
  spaFallback: boolean | null;
};

export async function fetchSiteWithConfig({
  endpoint,
  bearer,
  name
}: {
  endpoint: string;
  bearer: string;
  name: string;
}): Promise<{ siteId: string; config: SiteWebConfigRow } | null> {
  const client = createApiClient(endpoint, bearer);
  const data = await runOrm(
    client.site.findFirst({
      where: { name: { equalTo: name } },
      select: {
        id: true,
        siteWebConfig: { select: { id: true, cleanUrls: true, spaFallback: true } }
      }
    })
  );
  const site = data.site;
  if (!site?.siteWebConfig) return null;
  return { siteId: site.id, config: site.siteWebConfig };
}

export async function updateSiteWebConfig({
  endpoint,
  bearer,
  configId,
  patch
}: {
  endpoint: string;
  bearer: string;
  configId: string;
  patch: { cleanUrls?: boolean; spaFallback?: boolean };
}): Promise<SiteWebConfigRow> {
  const client = createApiClient(endpoint, bearer);
  const data = await runOrm(
    client.siteWebConfig.update({
      where: { id: configId },
      data: patch,
      select: { id: true, cleanUrls: true, spaFallback: true }
    })
  );
  const config = data.updateSiteWebConfig?.siteWebConfig;
  if (!config) throw new Error('updateSiteWebConfig returned no config.');
  return config;
}

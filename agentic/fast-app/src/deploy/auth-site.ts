/** A site of the project's database, with its backend-resolved origin. */
export type SiteRow = {
  id: string;
  name: string;
  origin: string | null;
};

/** The tenant API calls the step makes, run as the database owner. */
export type AuthSiteApi = {
  listSites(): Promise<SiteRow[]>;
  provisionSite(name: string): Promise<{ siteId: string; origin: string }>;
};

export type AuthSiteInput = {
  bound: { siteName: string } | null;
  newSiteName: () => string;
};

export type AuthSite = {
  siteId: string;
  siteName: string;
  siteUrl: string;
  changes: string[];
  extraSites: string[];
};

/**
 * Ensures the database has an app site and returns its backend-resolved origin
 * (via `sites_site_origin`), without constructing URLs on the client.
 */
export async function ensureAuthSite(api: AuthSiteApi, input: AuthSiteInput): Promise<AuthSite> {
  const changes: string[] = [];
  const sites = await api.listSites();
  const existing =
    sites.find((site) => site.name === input.bound?.siteName) ??
    (sites.length === 1 ? sites[0] : undefined);

  if (!existing && sites.length > 1) {
    throw new Error(extraSitesMessage(sites.map((site) => site.name)));
  }

  let siteId: string;
  let siteName: string;
  let siteUrl: string;
  if (existing) {
    if (!existing.origin) {
      throw new Error(`The site ${existing.name} has no backend-resolved origin.`);
    }
    siteId = existing.id;
    siteName = existing.name;
    siteUrl = existing.origin;
  } else {
    const name = input.newSiteName();
    const provisioned = await api.provisionSite(name);
    changes.push(`provisioned the site ${name}`);
    siteId = provisioned.siteId;
    siteName = name;
    siteUrl = provisioned.origin;
  }

  const extraSites = sites.filter((site) => site.id !== siteId).map((site) => site.name);
  return { siteId, siteName, siteUrl, changes, extraSites };
}

export function extraSitesMessage(extraSites: string[]): string {
  return (
    `This app's database has other sites besides its app site (${extraSites.join(', ')}). ` +
    'Its emails cannot build links until only one site is left.'
  );
}

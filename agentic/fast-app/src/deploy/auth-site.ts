/** A site of the project's database, with its backend-resolved origin. */
export type SiteRow = {
  id: string;
  name: string;
  isLocked: boolean;
  bucketId: string | null;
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
 * Ensures the database has a bucket-backed app site and returns its backend-resolved origin
 * (via `sites_site_origin`), without constructing URLs on the client. Locked sites (the default
 * account site) and sites without a bucket cannot hold a static release, so they are never a target.
 */
export async function ensureAuthSite(api: AuthSiteApi, input: AuthSiteInput): Promise<AuthSite> {
  const changes: string[] = [];
  const sites = (await api.listSites()).filter((site) => !site.isLocked && site.bucketId);
  // A bound site that is gone gets a new site: a remaining one may serve another app.
  const existing = input.bound
    ? sites.find((site) => site.name === input.bound.siteName)
    : sites.length === 1
      ? sites[0]
      : undefined;

  if (!existing && !input.bound && sites.length > 1) {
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
    `This app's database has several app sites (${extraSites.join(', ')}) and this project is bound to none of them. ` +
    'Deploy from the project that owns one, or delete the ones you do not need.'
  );
}

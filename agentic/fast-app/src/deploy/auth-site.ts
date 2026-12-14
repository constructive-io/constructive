/** A site of the project's database, as the tenant API lists it. */
export type SiteRow = {
  id: string;
  name: string;
  isPublished: boolean;
  hasBucket: boolean;
  metadata: { id: string; canonicalUrl: string | null } | null;
  hostnames: string[];
};

/** The tenant API calls the step makes, run as the database owner. */
export type AuthSiteApi = {
  listSites(): Promise<SiteRow[]>;
  provisionSite(name: string): Promise<{ siteId: string; hostname: string }>;
  createCanonicalUrl(siteId: string, canonicalUrl: string): Promise<void>;
  updateCanonicalUrl(metadataId: string, canonicalUrl: string): Promise<void>;
  deleteSite(siteId: string): Promise<void>;
};

export type AuthSiteInput = {
  bound: { siteName: string; siteUrl: string } | null;
  databaseName: string;
  newSiteName: () => string;
  siteUrl: (hostname: string) => string;
};

export type AuthSite = {
  siteId: string;
  siteName: string;
  siteUrl: string;
  changes: string[];
  extraSites: string[];
};

export function isPlaceholderSite(site: SiteRow, databaseName: string): boolean {
  return (
    site.name === databaseName &&
    !site.isPublished &&
    !site.hasBucket &&
    site.hostnames.length === 0
  );
}

function sameOrigin(a: string | null, b: string): boolean {
  if (!a) return false;
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function addressOf(site: SiteRow, input: AuthSiteInput): string {
  const bound = input.bound?.siteName === site.name ? input.bound.siteUrl : null;
  if (bound && site.hostnames.some((hostname) => sameOrigin(input.siteUrl(hostname), bound))) {
    return bound;
  }
  const hostname = site.hostnames[0];
  if (!hostname) {
    throw new Error(`The site ${site.name} has no hostname, so it has no address to link to.`);
  }
  return input.siteUrl(hostname);
}

/**
 * Ensures the database has one published-ready app site whose canonical URL is its
 * own address, deleting only the empty placeholder site created during provisioning.
 */
export async function ensureAuthSite(api: AuthSiteApi, input: AuthSiteInput): Promise<AuthSite> {
  const changes: string[] = [];
  const sites = await api.listSites();
  const placeholders = sites.filter((site) => isPlaceholderSite(site, input.databaseName));
  const candidates = sites.filter((site) => !placeholders.includes(site));
  const existing =
    candidates.find((site) => site.name === input.bound?.siteName) ??
    (candidates.length === 1 ? candidates[0] : undefined);

  if (!existing && candidates.length > 1) {
    throw new Error(extraSitesMessage(candidates.map((site) => site.name)));
  }

  let app: { id: string; name: string; url: string; metadata: SiteRow['metadata'] };
  if (existing) {
    app = {
      id: existing.id,
      name: existing.name,
      url: addressOf(existing, input),
      metadata: existing.metadata
    };
  } else {
    const name = input.newSiteName();
    const { siteId, hostname } = await api.provisionSite(name);
    changes.push(`provisioned the site ${name}`);
    app = { id: siteId, name, url: input.siteUrl(hostname), metadata: null };
  }

  if (!app.metadata) {
    await api.createCanonicalUrl(app.id, app.url);
    changes.push(`set the canonical URL to ${app.url}`);
  } else if (!sameOrigin(app.metadata.canonicalUrl, app.url)) {
    await api.updateCanonicalUrl(app.metadata.id, app.url);
    changes.push(`changed the canonical URL to ${app.url}`);
  }

  for (const placeholder of placeholders) {
    await api.deleteSite(placeholder.id);
    changes.push(`deleted the placeholder site ${placeholder.name}`);
  }

  const extraSites = candidates.filter((site) => site.id !== app.id).map((site) => site.name);
  return { siteId: app.id, siteName: app.name, siteUrl: app.url, changes, extraSites };
}

export function extraSitesMessage(extraSites: string[]): string {
  return (
    `This app's database has other sites besides its app site (${extraSites.join(', ')}). ` +
    'Its emails cannot build links until only one site is left.'
  );
}

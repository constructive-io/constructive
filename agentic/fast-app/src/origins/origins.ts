// The browser origins an app runs on, and which of the backend's two CORS lists
// each belongs in: `cors_settings` (GraphQL server) and storage module
// `allowed_origins` (bucket CORS rules).

/** Where the app runs: local preview/dev, deployed site, and platform dashboard. */
export type AppOrigins = {
  /** Local dev/preview server origin. */
  preview: string | null;
  /** The static site origin that Deploy publishes to. */
  site: string | null;
  /** The platform dashboard origin, which lists and uploads a database's files too. */
  dashboard: string | null;
};

/** `scheme://host[:port]` of a URL; null for anything else. */
export function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

const present = (origins: Array<string | null>): string[] => [
  ...new Set(origins.filter((o): o is string => Boolean(o)))
];

/** Origins the app's pages call its GraphQL APIs from. */
export function apiOrigins(origins: AppOrigins): string[] {
  return present([origins.preview, origins.site]);
}

/** Origins that upload to and download from the app's storage buckets. */
export function storageOrigins(origins: AppOrigins): string[] {
  return present([origins.preview, origins.site, origins.dashboard]);
}

/** The stored list with every wanted origin added; nothing is ever removed. */
export function withOrigins(
  current: readonly string[] | null | undefined,
  wanted: readonly string[]
): { next: string[]; added: string[] } {
  const have = new Set(current ?? []);
  const added = wanted.filter((origin) => !have.has(origin));
  return { next: [...(current ?? []), ...added], added };
}

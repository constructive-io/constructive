import type { ApiClient } from '../context';
import type { ProjectApi, ProjectApiEndpoint } from '../project-store';

/** One endpoint of an app: what speaks at the URL, and tags a reader filters by. */
export type EndpointTarget = { endpoint: string; kind: string; tags: string[] };

export type EndpointTargetName = 'app' | 'auth' | 'admin' | 'storage';
export type EndpointTargets = Record<EndpointTargetName, EndpointTarget>;

export const ENDPOINT_TARGET_NAMES = ['app', 'auth', 'admin', 'storage'] as const;

const API_TARGET_NAMES = { api: 'app', auth: 'auth', admin: 'admin', storage: 'storage' } as const;
const TARGET_TAGS = {
  app: ['role:data', 'sdk:app'],
  auth: ['role:auth', 'sdk:auth'],
  admin: ['role:admin', 'sdk:admin'],
  storage: ['role:storage'],
};

/** The step that restores an app entry a resolution needs, in words a failure can carry. */
export const endpointMissingHint = 'Bind the directory to the database again.';

/**
 * The endpoints of one app as plain data, in the shape of a stored CLI context (`name`, `endpoint`, `targets`). A build
 * writes it as its output; it holds no credentials.
 */
export type EndpointContext = {
  name: string;
  endpoint: string;
  targets: EndpointTargets;
  metadata: { databaseName: string };
};

/**
 * The endpoints context a build's cache file holds: the target map plus the binding it was written for, so a later
 * build can refuse a file that names another database or network. This is the shape the app template's reader accepts.
 */
export type EndpointsCache = Omit<EndpointContext, 'metadata'> & {
  metadata: { databaseId: string; network: string };
};

const PATH_CHARACTERS = ['/', '\\', '\0'];

/** Why `name` is not a context name, or null when it is. A context name becomes a file name, so it cannot name a path. */
export function contextNameError(name: string): string | null {
  if (name !== '' && name !== '.' && name !== '..' && !PATH_CHARACTERS.some((character) => name.includes(character))) return null;
  return `${JSON.stringify(name)} is not a valid context name: it must not be empty, "." or "..", and must not contain "/", "\\" or NUL.`;
}

export function safeEndpointUrl(candidate: string): string | undefined {
  const authority = /^https?:\/\/([^/?#\\]+)(?:[/?#]|$)/i.exec(candidate)?.[1];
  if (!authority || authority.includes('@') || /[\t\n\r\\]/.test(candidate)) return undefined;
  try {
    const url = new URL(candidate);
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username && !url.password && !url.hostname.endsWith('.') &&
      !url.href.includes('?') && !url.href.includes('#')
    ) return url.href;
  } catch {
    return undefined;
  }
}

export function endpointsFromApiRows(
  rows: readonly { name?: string | null; serviceUrl?: string | null }[],
  databaseName: string,
): EndpointTargets {
  const targets: Partial<EndpointTargets> = {};
  for (const [apiName, target] of Object.entries(API_TARGET_NAMES)) {
    const matches = rows.filter((api) => api?.name === apiName);
    if (matches.length > 1) throw new Error(`The database ${databaseName} has multiple published ${apiName} APIs.`);
    const endpoint = matches[0]?.serviceUrl;
    if (!endpoint) continue;
    if (!safeEndpointUrl(endpoint)) {
      throw new Error(`The database ${databaseName} has an unsafe serviceUrl for its ${apiName} API.`);
    }
    targets[target] = { endpoint, kind: 'graphql', tags: [...TARGET_TAGS[target]] };
  }
  const missing = ENDPOINT_TARGET_NAMES.filter((target) => !targets[target]);
  if (missing.length) throw new Error(`The database ${databaseName} has no published ${missing.join(', ')} endpoint.`);
  return targets as EndpointTargets;
}

export async function fetchDatabaseEndpoints(client: ApiClient, databaseId: string, databaseName: string): Promise<EndpointTargets> {
  const result = await client.api.findMany({
    select: { name: true, serviceUrl: true },
    where: { databaseId: { equalTo: databaseId }, isPublished: { equalTo: true }, name: { in: Object.keys(API_TARGET_NAMES) } },
  }).unwrap();
  return endpointsFromApiRows(result.apis?.nodes ?? [], databaseName);
}

/** The embedded endpoints of a database, from its published API targets. */
export function projectApiEndpoints(targets: EndpointTargets): ProjectApiEndpoint[] {
  return ENDPOINT_TARGET_NAMES.map((name) => ({
    name,
    kind: targets[name].kind,
    url: targets[name].endpoint,
    tags: targets[name].tags,
  }));
}

/** The apis entry of a database on a network, with its endpoints, as provisioning stores it. */
export function projectApiEntry(network: string, app: string, name: string, targets: EndpointTargets): ProjectApi {
  return { network, app, name, endpoints: projectApiEndpoints(targets) };
}

/** The app's endpoints as the target map an app builds from. */
export function endpointContextFromApi(api: ProjectApi, name = api.network): EndpointContext {
  const targets = {} as Record<string, EndpointTarget>;
  for (const endpoint of api.endpoints) {
    targets[endpoint.name] = {
      endpoint: endpoint.url,
      kind: endpoint.kind ?? 'graphql',
      tags: endpoint.tags ?? [],
    };
  }
  const missing = ENDPOINT_TARGET_NAMES.filter((target) => !targets[target]?.endpoint);
  if (missing.length) {
    throw new Error(`The database ${api.name} has no ${missing.join(', ')} endpoint.`);
  }
  return {
    name,
    endpoint: targets.app.endpoint,
    targets: targets as EndpointTargets,
    metadata: { databaseName: api.name },
  };
}

/** The app's endpoints as the cache file a build reads, naming the binding it was written for. */
export function endpointsCacheFromApi(api: ProjectApi, network = api.network): EndpointsCache {
  const context = endpointContextFromApi(api, network);
  return { name: context.name, endpoint: context.endpoint, targets: context.targets, metadata: { databaseId: api.app, network } };
}

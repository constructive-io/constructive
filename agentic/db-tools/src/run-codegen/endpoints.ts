import type { ApiClient } from '../context';
import type { Result } from '../failure';
import { classifyBackendErrors, type GraphQLError } from '../graphql-http';
import type { ProjectBindingRead } from '../project-binding';
import { type HostProjectStore, type ProjectApi, type ProjectApiEndpoint, refreshProjectApi } from '../project-store';

/** One endpoint of an app: what speaks at the URL, and tags a reader filters by. */
export type EndpointTarget = { endpoint: string; kind: string; tags: string[] };

export type EndpointTargetName = 'app' | 'auth' | 'admin' | 'storage';
export type EndpointTargets = Record<EndpointTargetName, EndpointTarget> & Partial<Record<string, EndpointTarget>>;

export const ENDPOINT_TARGET_NAMES = ['app', 'auth', 'admin', 'storage'] as const;

const TARGET_TAGS: Partial<Record<string, string[]>> = {
  app: ['role:data', 'sdk:app'],
  auth: ['role:auth', 'sdk:auth'],
  admin: ['role:admin', 'sdk:admin'],
  storage: ['role:storage'],
  usage: ['role:usage'],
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
  const targets = new Map<string, EndpointTarget | undefined>();
  for (const row of rows) {
    const apiName = row?.name;
    if (!apiName) continue;
    const target = apiName === 'api' ? 'app' : apiName;
    if (targets.has(apiName)) throw new Error(`The database ${databaseName} has multiple published ${apiName} APIs.`);
    const endpoint = row.serviceUrl;
    if (endpoint && !safeEndpointUrl(endpoint)) {
      throw new Error(`The database ${databaseName} has an unsafe serviceUrl for its ${apiName} API.`);
    }
    const tags = Object.hasOwn(TARGET_TAGS, target) ? TARGET_TAGS[target] ?? [] : [];
    targets.set(apiName, endpoint ? { endpoint, kind: 'graphql', tags: [...tags] } : undefined);
  }
  const api = targets.get('api');
  if (api) targets.set('app', api);
  targets.delete('api');
  const missing = ENDPOINT_TARGET_NAMES.filter((target) => !targets.get(target));
  if (missing.length) throw new Error(`The database ${databaseName} has no published ${missing.join(', ')} endpoint.`);
  const ordered = new Set([...ENDPOINT_TARGET_NAMES, ...Array.from(targets.keys()).sort()]);
  return Object.fromEntries(Array.from(ordered, (name) => [name, targets.get(name)]).filter(([, target]) => target)) as EndpointTargets;
}

export async function fetchDatabaseEndpoints(client: ApiClient, databaseId: string, databaseName: string): Promise<EndpointTargets> {
  const result = await client.api.findMany({
    select: { name: true, serviceUrl: true },
    where: { databaseId: { equalTo: databaseId }, isPublished: { equalTo: true } },
  }).unwrap();
  return endpointsFromApiRows(result.apis?.nodes ?? [], databaseName);
}

/** Whether an authoritative HTTPS endpoint is the TLS-ready form of a cached HTTP endpoint. */
function endpointTlsUpgrade(cached: string, published: string): boolean {
  const from = new URL(cached);
  const to = new URL(published);
  return from.protocol === 'http:' && to.protocol === 'https:' &&
    from.hostname === to.hostname && from.port === to.port && from.pathname === to.pathname;
}

/** Check a binding's cached URLs against its published APIs and refresh a same-target TLS upgrade. */
export async function refreshBoundProjectEndpoints(
  client: ApiClient,
  store: HostProjectStore,
  { api, projectId, databaseId }: Pick<ProjectBindingRead, 'api' | 'projectId' | 'databaseId'>,
  hint = endpointMissingHint,
  options: { allowUnavailableLookup?: boolean; persist?: boolean } = {},
): Promise<Result<ProjectApi>> {
  const fail = (message: string): Result<ProjectApi> => ({ kind: 'failed', failure: { code: 'failed', message, hint } });
  if (!api.endpoints.length) return { kind: 'ok', value: api };
  if (api.endpoints.some(({ url }) => !safeEndpointUrl(url))) {
    return fail(`The project entry for database ${databaseId} has an unsafe endpoint URL. Nothing was sent to it.`);
  }
  let published: EndpointTargets;
  try {
    published = await fetchDatabaseEndpoints(client, databaseId, api.name);
  } catch (err) {
    const errors = (err as { errors?: GraphQLError[] } | null)?.errors;
    if (options.allowUnavailableLookup && Array.isArray(errors)) {
      const kind = classifyBackendErrors(errors);
      if (kind === 'auth' || kind === 'forbidden' || kind === 'network' || kind === 'server') {
        return { kind: 'ok', value: api };
      }
    }
    return fail(`Could not read the published endpoints for database ${databaseId}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const endpoints: ProjectApiEndpoint[] = [];
  for (const cached of api.endpoints) {
    const { name, url } = cached;
    const authoritative = Object.hasOwn(published, name) ? published[name]?.endpoint : undefined;
    if (authoritative && safeEndpointUrl(url) === safeEndpointUrl(authoritative)) {
      endpoints.push(cached);
      continue;
    }
    if (!authoritative || !endpointTlsUpgrade(url, authoritative)) {
      return fail(`The project entry for database ${databaseId} targets an unrecognized ${name} endpoint. Nothing was sent to it.`);
    }
    endpoints.push({ ...cached, url: authoritative });
  }
  if (endpoints.every((endpoint, index) => endpoint === api.endpoints[index])) return { kind: 'ok', value: api };
  const refreshed = { ...api, endpoints };
  if (options.persist === false) return { kind: 'ok', value: refreshed };
  try {
    refreshProjectApi(store, projectId, api, refreshed);
  } catch (err) {
    return fail(`Could not save the refreshed endpoints for database ${databaseId}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { kind: 'ok', value: refreshed };
}

/** The embedded endpoints of a database, from its published API targets. */
export function projectApiEndpoints(targets: EndpointTargets): ProjectApiEndpoint[] {
  return Object.keys(targets).flatMap((name) => {
    const target = targets[name];
    return target ? [{
      name,
      kind: target.kind,
      url: target.endpoint,
      tags: target.tags,
    }] : [];
  });
}

/** The apis entry of a database on a network, with its endpoints, as provisioning stores it. */
export function projectApiEntry(network: string, app: string, name: string, targets: EndpointTargets): ProjectApi {
  return { network, app, name, endpoints: projectApiEndpoints(targets) };
}

/** The app's endpoints as the target map an app builds from. */
export function endpointContextFromApi(api: ProjectApi, name = api.network): EndpointContext {
  const targets = Object.fromEntries(api.endpoints.map((endpoint) => [
    endpoint.name, {
      endpoint: endpoint.url,
      kind: endpoint.kind ?? 'graphql',
      tags: endpoint.tags ?? [],
    },
  ]));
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

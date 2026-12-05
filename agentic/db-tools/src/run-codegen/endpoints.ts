/** One endpoint of an app: what speaks at the URL, and tags a reader filters by. */
export type EndpointTarget = { endpoint: string; kind: string; tags: string[] };

export type EndpointTargetName = 'app' | 'auth' | 'admin' | 'storage';
export type EndpointTargets = Record<EndpointTargetName, EndpointTarget>;

export const ENDPOINT_TARGET_NAMES = ['app', 'auth', 'admin', 'storage'] as const;

/** One endpoint of an app on a network, as the network context stores it. */
export type AppEndpoint = {
  name: string;
  kind?: string;
  url: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
};

/**
 * An app (a database) on a network, listed inside that network's context. Keyed by the database id, with the database
 * name for display and lookup; it holds no credentials.
 */
export type AppEntry = {
  id: string;
  name: string;
  ownerId?: string;
  endpoints: AppEndpoint[];
  metadata?: Record<string, unknown>;
};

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

/**
 * The target map of one database, derived locally from the control api endpoint: swap its first host label for the
 * per-database vhost of each plane (api.example.com becomes admin-<db>.example.com). No request is made: the app is
 * decoupled from the backend, and the app entry provisioning stores is all it reads. The data plane is `api-<db>`, not
 * `app-<db>`. Throws when the api endpoint is not a URL.
 */
export function derivePlaneEndpoints(apiEndpoint: string, databaseName: string): EndpointTargets {
  const control = new URL(apiEndpoint);
  const derive = (label: string, tags: string[]): EndpointTarget => {
    const url = new URL(control.toString());
    const labels = url.hostname.split('.');
    const first = labels[0];
    labels[0] = `${label}-${databaseName}`;
    url.hostname = labels.join('.');
    // A host that takes no vhost (an IP literal, for one) leaves the assignment unchanged: every plane would be
    // the control endpoint, which is not a plane. Refuse it instead of writing an app context that sends app
    // traffic to the platform API.
    if (url.hostname === control.hostname && labels[0] !== first) {
      throw new Error(
        `Cannot derive the ${label} endpoint from ${apiEndpoint}: its host takes no per-database vhost. Use a hostname such as api.example.com.`,
      );
    }
    // A stored endpoint never carries credentials or one-off state: userinfo,
    // query and fragment of the control endpoint do not belong to any plane.
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return { endpoint: url.toString(), kind: 'graphql', tags };
  };
  return {
    app: derive('api', ['role:data', 'sdk:app']),
    auth: derive('auth', ['role:auth', 'sdk:auth']),
    admin: derive('admin', ['role:admin', 'sdk:admin']),
    storage: derive('storage', ['role:storage']),
  };
}

export function endpointContext(name: string, databaseName: string, targets: EndpointTargets): EndpointContext {
  return {
    name,
    endpoint: targets.app.endpoint,
    targets,
    metadata: { databaseName },
  };
}

/** The app entry of a database, from the plane targets derived for it. */
export function appEntry(
  id: string,
  databaseName: string,
  ownerId: string | undefined,
  targets: EndpointTargets,
): AppEntry {
  return {
    id,
    name: databaseName,
    ...(ownerId ? { ownerId } : {}),
    endpoints: ENDPOINT_TARGET_NAMES.map((name) => ({
      name,
      kind: targets[name].kind,
      url: targets[name].endpoint,
      tags: targets[name].tags,
    })),
  };
}

/** The app's endpoints as the target map an app builds from. */
export function endpointContextFromApp(app: AppEntry, name: string): EndpointContext {
  const targets = {} as Record<string, EndpointTarget>;
  for (const endpoint of app.endpoints) {
    targets[endpoint.name] = {
      endpoint: endpoint.url,
      kind: endpoint.kind ?? 'graphql',
      tags: endpoint.tags ?? [],
    };
  }
  const missing = ENDPOINT_TARGET_NAMES.filter((name) => !targets[name]?.endpoint);
  if (missing.length) {
    throw new Error(`The app ${app.name} has no ${missing.join(', ')} endpoint.`);
  }
  return endpointContext(name, app.name, targets as EndpointTargets);
}

/** The app's endpoints as the cache file a build reads, naming the binding it was written for. */
export function endpointsCacheFromApp(app: AppEntry, network: string): EndpointsCache {
  const { metadata: _metadata, ...context } = endpointContextFromApp(app, network);
  return { ...context, metadata: { databaseId: app.id, network } };
}

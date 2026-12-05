import { mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** One endpoint of an endpoints file: what speaks at the URL, and tags a reader filters by. */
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
 * The endpoints of one environment as plain data, in the shape of a stored CLI context (`name`, `endpoint`,
 * `targets`). An app imports the file of the environment it is built for; it holds no credentials.
 */
export type EndpointContext = {
  name: string;
  endpoint: string;
  targets: EndpointTargets;
  metadata: { databaseName: string };
};

/**
 * The environment an endpoints file is named for. A host that knows its deployment names it (`local`, `staging`,
 * `prod`); the default mapping reads the host of the api endpoint: `local` on this machine (localhost or any
 * loopback), `prod` on the production backend (api.launchql.dev), else the host without its first label
 * (api.example.com is "example.com") — which serves custom backends and the CLI, where no deployment name is ever
 * configured.
 */
export function endpointEnvironment(apiEndpoint: string, hostEnvironment?: string): string {
  if (hostEnvironment) return hostEnvironment.toLowerCase();
  const { hostname } = new URL(apiEndpoint);
  const labels = hostname.split('.');
  if (labels[labels.length - 1] === 'localhost' || /^127(\.\d{1,3}){3}$/.test(hostname) || hostname === '[::1]') return 'local';
  const fallback = (labels.length > 1 ? labels.slice(1) : labels).join('.').toLowerCase();
  return fallback === 'launchql.dev' ? 'prod' : fallback;
}

/** Where the endpoints of an environment go, relative to the app. */
export const endpointsFile = (environment: string): string => `.constructive/endpoints/${environment}.json`;

/**
 * The target map of one database, derived locally from the control api endpoint: swap its first host label for the
 * per-database vhost of each plane (api.example.com becomes admin-<db>.example.com). No request is made: the app is
 * decoupled from the backend, and the file provisioning writes is all it reads. The data plane is `api-<db>`, not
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
    // An endpoints file never carries credentials or one-off state: userinfo,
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

export function endpointContext(environment: string, databaseName: string, targets: EndpointTargets): EndpointContext {
  return {
    name: environment,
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

/** The app's endpoints as the project file's target map, in the shape an app builds from. */
export function endpointContextFromApp(app: AppEntry, environment: string): EndpointContext {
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
  return endpointContext(environment, app.name, targets as EndpointTargets);
}

/** Whether `target` is `root` or inside it, by the words of the two paths. */
const within = (root: string, target: string): boolean => {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

/**
 * The real path of `dir` with its parts that do not exist yet appended: the deepest existing ancestor is resolved,
 * so a link on the way is followed before anything is created.
 */
async function resolvedDir(dir: string): Promise<string> {
  const missing: string[] = [];
  let at = dir;
  for (;;) {
    try {
      return path.join(await realpath(at), ...missing.reverse());
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      const parent = path.dirname(at);
      if (parent === at) return path.join(at, ...missing.reverse());
      missing.push(path.basename(at));
      at = parent;
    }
  }
}

/**
 * Write the context atomically inside the app: readers only ever see no file or the whole file. The write is refused
 * when the endpoints directory resolves outside `projectRoot`, so a link cannot put the file outside the project.
 */
export async function writeEndpointContextAtomic(
  appDir: string,
  context: EndpointContext,
  projectRoot: string = appDir,
): Promise<void> {
  const file = path.join(appDir, endpointsFile(context.name));
  const dir = await resolvedDir(path.dirname(file));
  if (!within(await resolvedDir(projectRoot), dir)) {
    throw new Error(`${endpointsFile(context.name)} was not written: its directory links outside the project.`);
  }
  await mkdir(dir, { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(context, null, 2)}\n`);
    await rename(temporary, file);
  } catch (err) {
    await rm(temporary, { force: true }).catch(() => {});
    throw err;
  }
}

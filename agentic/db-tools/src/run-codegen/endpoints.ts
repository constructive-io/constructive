import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** One endpoint of an endpoints file: what speaks at the URL, and tags a reader filters by. */
export type EndpointTarget = { endpoint: string; kind: string; tags: string[] };

export type EndpointTargetName = 'app' | 'auth' | 'admin' | 'storage';
export type EndpointTargets = Record<EndpointTargetName, EndpointTarget>;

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
  if (hostEnvironment) return hostEnvironment;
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
    labels[0] = `${label}-${databaseName}`;
    url.hostname = labels.join('.');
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

/** Write the context atomically inside the app: readers only ever see no file or the whole file. */
export async function writeEndpointContextAtomic(appDir: string, context: EndpointContext): Promise<void> {
  const file = path.join(appDir, endpointsFile(context.name));
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(context, null, 2)}\n`);
    await rename(temporary, file);
  } catch (err) {
    await rm(temporary, { force: true }).catch(() => {});
    throw err;
  }
}

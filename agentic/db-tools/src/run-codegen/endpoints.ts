import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { api } from '@constructive-io/sdk';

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
 * The environment a backend is, by the host of its api endpoint: `local` on this machine, else the host without its
 * first label (api.example.com is "example.com").
 */
export function endpointEnvironment(apiEndpoint: string): string {
  const { hostname } = new URL(apiEndpoint);
  const labels = hostname.split('.');
  if (labels[labels.length - 1] === 'localhost' || /^127(\.\d{1,3}){3}$/.test(hostname) || hostname === '[::1]') return 'local';
  return (labels.length > 1 ? labels.slice(1) : labels).join('.').toLowerCase();
}

/** Where the endpoints of an environment go, relative to the app. */
export const endpointsFile = (environment: string): string => `.constructive/endpoints/${environment}.json`;

/** The route row of the platform api plane that `readEndpointRows` returns, with the API and domain it joins. */
export type EndpointRouteRow = {
  path?: string | null;
  priority?: number | null;
  isActive?: boolean | null;
  targetApi?: { name?: string | null; isPublished?: boolean | null } | null;
  domain?: { hostname?: string | null } | null;
};

/** Read the database's routes once through the platform api plane, with the account bearer provisioning uses. */
export async function readEndpointRows(args: { apiEndpoint: string; bearer: string; databaseId: string }): Promise<EndpointRouteRow[]> {
  const client = api.createClient({
    adapter: new api.FetchAdapter(args.apiEndpoint, { Authorization: `Bearer ${args.bearer}` }),
  });
  const result = await client.route
    .findMany({
      select: {
        path: true,
        priority: true,
        isActive: true,
        targetApi: { select: { name: true, isPublished: true } },
        domain: { select: { hostname: true } },
      },
      where: { databaseId: { equalTo: args.databaseId } },
      first: 100,
    })
    .unwrap();
  return (result.routes?.nodes ?? []) as EndpointRouteRow[];
}

const TARGET_OF_API: Readonly<Record<string, EndpointTargetName>> = {
  api: 'app',
  auth: 'auth',
  admin: 'admin',
  storage: 'storage',
};

const TAGS: Readonly<Record<EndpointTargetName, string[]>> = {
  app: ['role:data', 'sdk:app'],
  auth: ['role:auth', 'sdk:auth'],
  admin: ['role:admin', 'sdk:admin'],
  storage: ['role:storage'],
};

function endpointUrl(protocol: string, hostname: string, routePath: string | null | undefined): string {
  const base = routePath && routePath.startsWith('/') ? routePath : '/';
  const graphqlPath = base === '/' ? '/graphql' : `${base}/graphql`;
  return `${protocol}//${hostname}${graphqlPath}`;
}

/**
 * Build the app's target map from route rows. Active routes of published APIs only; anything else stays out. The
 * data API is named `api` on the backend and `app` in the file. When several routes match one API, the highest
 * priority wins. The protocol is the control api endpoint's; the host and path come from the rows.
 */
export function targetsFromRows(rows: readonly EndpointRouteRow[], apiEndpoint: string): Partial<EndpointTargets> {
  const protocol = new URL(apiEndpoint).protocol;
  const targets: Partial<EndpointTargets> = {};
  const priorities: Partial<Record<EndpointTargetName, number>> = {};
  for (const row of rows) {
    if (row.isActive !== true || row.targetApi?.isPublished !== true) continue;
    const name = row.targetApi.name ?? '';
    const targetName = TARGET_OF_API[name];
    const hostname = row.domain?.hostname;
    if (!targetName || !hostname) continue;
    const priority = row.priority ?? 0;
    if ((priorities[targetName] ?? Number.NEGATIVE_INFINITY) > priority) continue;
    priorities[targetName] = priority;
    targets[targetName] = {
      endpoint: endpointUrl(protocol, hostname, row.path),
      kind: 'graphql',
      tags: [...TAGS[targetName]],
    };
  }
  return targets;
}

/** The complete target map provisioning writes, or an error naming the targets the route rows did not give. */
export function requireEndpointTargets(targets: Partial<EndpointTargets>): EndpointTargets {
  const missing = (['app', 'auth', 'admin', 'storage'] as const).filter((name) => !targets[name]?.endpoint);
  if (missing.length) throw new Error(`the route rows gave no ${missing.join(', ')} target`);
  return targets as EndpointTargets;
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

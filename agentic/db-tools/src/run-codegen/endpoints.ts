export type PlaneEndpoints = { admin: string; auth: string; app: string };

// Codegen and the Next.js dev server default every per-DB vhost to a local
// host, which only exists on a local backend. Derive the real vhosts from the
// api endpoint the binding belongs to by swapping its first host label
// (api.example.com -> admin-<db>.example.com) — the same scheme context.ts uses
// for the data plane. The app DATA plane is `api-<db>`, not `app-<db>`.
export function derivePlaneEndpoints(
  apiEndpoint: string,
  databaseName: string,
): PlaneEndpoints | undefined {
  const derive = (label: string): string | undefined => {
    try {
      const url = new URL(apiEndpoint);
      const labels = url.hostname.split('.');
      labels[0] = `${label}-${databaseName}`;
      url.hostname = labels.join('.');
      return url.toString();
    } catch {
      return undefined;
    }
  };
  const admin = derive('admin');
  const auth = derive('auth');
  const app = derive('api');
  return admin && auth && app ? { admin, auth, app } : undefined;
}

// The template's graphql-codegen.config.ts honors CODEGEN_*_ENDPOINT for the
// URL and CODEGEN_*_HOST for the Host header; set both so scheme and routing
// stay in sync on any backend.
export function codegenEndpointEnv(planes: PlaneEndpoints): Record<string, string> {
  return {
    CODEGEN_ADMIN_ENDPOINT: planes.admin,
    CODEGEN_ADMIN_HOST: new URL(planes.admin).host,
    CODEGEN_AUTH_ENDPOINT: planes.auth,
    CODEGEN_AUTH_HOST: new URL(planes.auth).host,
    CODEGEN_APP_ENDPOINT: planes.app,
    CODEGEN_APP_HOST: new URL(planes.app).host,
  };
}

// .env.local for the dev server: the template's runtime config falls back to
// localhost vhosts unless NEXT_PUBLIC_*_ENDPOINT overrides are present.
export function envLocalContent(
  databaseName: string,
  planes: PlaneEndpoints | undefined,
): string {
  const lines = [`NEXT_PUBLIC_DB_NAME=${databaseName}`];
  if (planes) {
    lines.push(
      `NEXT_PUBLIC_ADMIN_ENDPOINT=${planes.admin}`,
      `NEXT_PUBLIC_AUTH_ENDPOINT=${planes.auth}`,
      `NEXT_PUBLIC_APP_ENDPOINT=${planes.app}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** One endpoint of an endpoints file: what speaks at the URL, and tags a reader filters by. */
export type EndpointTarget = { endpoint: string; kind: string; tags: string[] };

/**
 * The endpoints of one environment as plain data, in the shape of a stored CLI context (`name`, `endpoint`,
 * `targets`). An app imports the file of the environment it is built for; it holds no credentials.
 */
export type EndpointContext = {
  name: string;
  endpoint: string;
  targets: Record<keyof PlaneEndpoints, EndpointTarget>;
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

export function endpointContext(environment: string, databaseName: string, planes: PlaneEndpoints): EndpointContext {
  const target = (plane: keyof PlaneEndpoints, role: string): EndpointTarget => ({
    endpoint: planes[plane],
    kind: 'graphql',
    tags: [`role:${role}`, `sdk:${plane}`],
  });
  return {
    name: environment,
    endpoint: planes.app,
    targets: { app: target('app', 'data'), auth: target('auth', 'auth'), admin: target('admin', 'admin') },
    metadata: { databaseName },
  };
}

import { deriveSubdomainEndpoint } from '@agentic-kit/db-tools';
import { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as path from 'path';

import { checkContextName, ContextNameError, currentContextName, isContextName, loadSession, storeDirs } from './account-store';
import { listAgentNames } from './agent-store';

/** Every Constructive plane a binary talks to, one GraphQL endpoint each, as text: what a record on disk holds. */
export interface BackendEndpoints {
  apiEndpoint: string;
  authEndpoint: string;
  modulesEndpoint: string;
  agentEndpoint: string;
  computeEndpoint: string;
}

/**
 * An endpoint that passed the endpoint check: an absolute https URL, or http on this machine, with no user name or
 * password. The mark is a type only, so a value gets it from the check alone, through every copy of this package.
 */
export type Endpoint = string & { readonly __checkedEndpoint: true };

/**
 * A backend whose five endpoints passed the endpoint check. Only `backendFromEndpoints` and the readers of the store
 * make one, so no request can go to an endpoint that was never checked.
 */
export type BackendConfig = { readonly [K in keyof BackendEndpoints]: Endpoint };

export const PLANES = ['api', 'auth', 'modules', 'agent', 'compute'] as const;
export type Plane = (typeof PLANES)[number];

const KEY: Record<Plane, keyof BackendConfig> = {
  api: 'apiEndpoint',
  auth: 'authEndpoint',
  modules: 'modulesEndpoint',
  agent: 'agentEndpoint',
  compute: 'computeEndpoint'
};

export function planeEndpoint(config: BackendEndpoints, plane: Plane): string {
  return config[KEY[plane]];
}

/** The planes whose endpoints differ, compared exactly (no case or slash folding). */
export function differingPlanes(a: BackendEndpoints, b: BackendEndpoints): Plane[] {
  return PLANES.filter((plane) => planeEndpoint(a, plane) !== planeEndpoint(b, plane));
}

/**
 * A stored context: complete, lacking planes (a context another app wrote;
 * planes are never filled in), holding an endpoint that fails the endpoint
 * check (`plane`, `problem`), or stored under a name that is not a valid
 * context name (`reason`). No function sends anything to a context that is not
 * complete.
 */
export type BackendContext =
  | { name: string; current: boolean; status: 'complete'; backend: BackendConfig }
  | { name: string; current: boolean; status: 'incomplete'; missing: Plane[]; apiEndpoint?: string }
  | { name: string; current: boolean; status: 'invalid'; plane: Plane; problem: string }
  | { name: string; current: boolean; status: 'invalid-name'; reason: string };

export type EndpointProblem = 'not-a-url' | 'scheme' | 'insecure' | 'userinfo' | 'not-derivable';

/**
 * Whether `url` names this machine, where plain http never crosses a network: a host whose last label is localhost,
 * an IPv4 address in 127/8, or ::1.
 */
export function isLoopback(url: URL): boolean {
  const host = url.hostname;
  return host.split('.').pop() === 'localhost' || /^127(\.\d{1,3}){3}$/.test(host) || host === '[::1]';
}

/** An endpoint that cannot name a backend. The message never shows userinfo. */
export class EndpointError extends Error {
  constructor(
    readonly reason: EndpointProblem,
    readonly plane: Plane,
    message: string
  ) {
    super(message);
    this.name = 'EndpointError';
  }
}

function stripAuthorityUserinfo(raw: string): string {
  if (raw.includes('://')) {
    return raw.replace(/(\/\/)[^/?#\\]*@/, '$1');
  }
  return raw.replace(/^[^/?#\\]*@/, '');
}

function shown(endpoint: string): string {
  if (!endpoint.includes('://') && /^[^/?#\\]*@/.test(endpoint)) {
    return stripAuthorityUserinfo(endpoint);
  }
  try {
    const url = new URL(endpoint);
    url.username = '';
    url.password = '';
    return url.toString();
  } catch {
    return stripAuthorityUserinfo(endpoint);
  }
}

/** `raw` as an endpoint of `plane`, or the `EndpointError` that says why it cannot be one. */
export function checkedEndpoint(plane: Plane, raw: string): Endpoint {
  const endpoint = raw.trim();
  if (!endpoint.includes('://') && /^[^/?#\\]*@/.test(endpoint)) {
    throw new EndpointError(
      'userinfo',
      plane,
      `The ${plane} endpoint ${shown(endpoint) || '(redacted)'} has a user name or password in it, which would go to every plane. Remove it; sign in with email and password instead.`
    );
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new EndpointError('not-a-url', plane, `The ${plane} endpoint "${shown(endpoint) || '(empty)'}" is not an absolute URL. Pass one such as https://${plane}.example.com/graphql.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EndpointError('scheme', plane, `The ${plane} endpoint ${shown(endpoint)} uses ${url.protocol}, but only http and https are supported. Pass an http or https URL.`);
  }
  if (url.port === '0') {
    throw new EndpointError('not-a-url', plane, `The ${plane} endpoint "${shown(endpoint)}" uses port 0, which is not a valid port. Pass a port between 1 and 65535.`);
  }
  if (url.protocol === 'http:' && !isLoopback(url)) {
    throw new EndpointError(
      'insecure',
      plane,
      `The ${plane} endpoint ${shown(endpoint)} uses plain http on a host that is not this machine, so the password and keys sent to it would cross the network unencrypted. Use its https URL; plain http is accepted only for localhost.`
    );
  }
  if (url.username || url.password) {
    throw new EndpointError('userinfo', plane, `The ${plane} endpoint ${shown(endpoint)} has a user name or password in it, which would go to every plane. Remove it; sign in with email and password instead.`);
  }
  return url.toString() as Endpoint;
}

/** Five endpoints of a backend, each checked as given, none derived. Throws `EndpointError`. */
export function checkedBackend(endpoints: BackendEndpoints): BackendConfig {
  return Object.fromEntries(PLANES.map((plane) => [KEY[plane], checkedEndpoint(plane, endpoints[KEY[plane]] ?? '')])) as unknown as BackendConfig;
}

/**
 * The planes share the api endpoint's host scheme only when the host is
 * `api.<rest>` (api.example.com -> auth.example.com). Any other host would send
 * the password to a host the user never named, so it must give every plane.
 */
function derivesPlanes(api: Endpoint): boolean {
  const labels = new URL(api).hostname.split('.');
  return labels[0] === 'api' && labels.length >= 2 && labels.every((label) => label !== '');
}

function derivedEndpoint(api: Endpoint, plane: Plane): Endpoint {
  if (!derivesPlanes(api)) {
    throw new EndpointError(
      'not-derivable',
      plane,
      `Cannot derive the ${plane} endpoint from ${shown(api)}: the other planes are derived only from a host that starts with "api.". Give every plane endpoint explicitly (auth, modules, agent and compute).`
    );
  }
  return deriveSubdomainEndpoint(api, plane) as Endpoint;
}

/**
 * The planes a backend serves beside the five a context stores. A context never stores them: each is derived from the
 * api endpoint as a missing plane of the five is, so only a backend on an `api.<rest>` host has them.
 */
export const DERIVED_PLANES = ['admin', 'usage', 'storage', 'objects', 'config', 'remote'] as const;
export type DerivedPlane = (typeof DERIVED_PLANES)[number];

/** The endpoint of `plane` of `backend`, or null when its api host does not start with "api.". */
export function derivedPlaneEndpoint(backend: BackendConfig, plane: DerivedPlane): Endpoint | null {
  return derivesPlanes(backend.apiEndpoint) ? (deriveSubdomainEndpoint(backend.apiEndpoint, plane) as Endpoint) : null;
}

/**
 * The backend that `api` names. A plane given explicitly is used as is; a
 * missing one is derived from an `api.<rest>` host. Throws `EndpointError`.
 */
export function backendFromEndpoints(endpoints: { api: string } & Partial<Record<Exclude<Plane, 'api'>, string>>): BackendConfig {
  const api = checkedEndpoint('api', endpoints.api ?? '');
  const config: Record<string, Endpoint> = { apiEndpoint: api };
  for (const plane of PLANES) {
    if (plane === 'api') continue;
    const given = endpoints[plane];
    config[KEY[plane]] = given !== undefined ? checkedEndpoint(plane, given) : derivedEndpoint(api, plane);
  }
  return config as unknown as BackendConfig;
}

/**
 * The backend endpoint grid shared with Desktop: every plane is
 * `{scheme}://{plane}.{suffix}[:{port}]/graphql`, with the same scheme, suffix
 * and port. Anything else is not one of the well-known grids.
 */
function endpointGrid(
  config: BackendEndpoints,
  { allowTrailingSlash = false } = {}
): { scheme: string; suffix: string; port: string } | null {
  let grid: { scheme: string; suffix: string; port: string } | null = null;
  for (const plane of PLANES) {
    let url: URL;
    try {
      url = new URL(planeEndpoint(config, plane));
    } catch {
      return null;
    }
    const validPath = url.pathname === '/graphql' || (allowTrailingSlash && url.pathname === '/graphql/');
    if (!validPath || url.search || url.hash || url.username || url.password) return null;
    if (!url.hostname.startsWith(`${plane}.`)) return null;
    const next = { scheme: url.protocol, suffix: url.hostname.slice(plane.length + 1), port: url.port };
    if (!next.suffix) return null;
    if (grid === null) grid = next;
    else if (grid.scheme !== next.scheme || grid.suffix !== next.suffix || grid.port !== next.port) return null;
  }
  return grid;
}

/**
 * The origin of the realm's hosted web pages (`/auth/start` for browser SSO), on the same host grid as the five
 * planes (`app.<suffix>`). Null when the backend's planes do not share one grid.
 */
export function hostedPagesOrigin(config: BackendEndpoints): string | null {
  const grid = endpointGrid(config, { allowTrailingSlash: true });
  if (!grid) return null;
  return `${grid.scheme}//app.${grid.suffix}${grid.port ? `:${grid.port}` : ''}`;
}

/**
 * A backend is a named context in the shared store. The two well-known endpoint
 * grids keep the names existing Desktop sessions and model keys already use:
 * localnet for `http://*.localhost/graphql` on port 80, devnet for
 * `https://*.launchql.dev/graphql` on port 443. Every other backend is named
 * after the api endpoint's host without a leading `api.`
 * (https://api.example.com/graphql -> example.com), a port joined by a dash
 * (example.com-8443). Credentials hang off the context, so each backend keeps
 * an independent session.
 */
export function contextNameFor(config: BackendEndpoints): string {
  const grid = endpointGrid(config);
  if (grid?.scheme === 'http:' && grid.suffix === 'localhost' && grid.port === '') return 'localnet';
  if (grid?.scheme === 'https:' && grid.suffix === 'launchql.dev' && grid.port === '') return 'devnet';
  const { host, hostname } = new URL(config.apiEndpoint);
  const labels = hostname.split('.');
  const raw = labels[0] === 'api' && labels.length >= 2 ? host.slice('api.'.length) : host;
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .slice(0, 100)
    .replace(/[^a-z0-9]+$/, '');
  return checkContextName(name || 'backend');
}

type Targets = Record<string, { endpoint: string }> | undefined;

/** A stored context under a valid name: complete or lacking planes. */
export type NamedBackendContext = Exclude<BackendContext, { status: 'invalid-name' }>;

/** A stored context read back: its endpoints pass the same check as new ones, or it is `incomplete` or `invalid`. */
function fromTargets(name: string, current: boolean, targets: Targets): NamedBackendContext {
  const missing = PLANES.filter((plane) => !targets?.[plane]?.endpoint);
  if (missing.length > 0) {
    const rawApi = targets?.api?.endpoint?.trim();
    const apiEndpoint = rawApi ? shown(rawApi) : undefined;
    return { name, current, status: 'incomplete', missing, ...(apiEndpoint ? { apiEndpoint } : {}) };
  }
  try {
    const endpoints = Object.fromEntries(PLANES.map((plane) => [KEY[plane], targets[plane].endpoint])) as unknown as BackendEndpoints;
    return { name, current, status: 'complete', backend: checkedBackend(endpoints) };
  } catch (err) {
    if (!(err instanceof EndpointError)) throw err;
    return { name, current, status: 'invalid', plane: err.plane, problem: err.message };
  }
}

/** One stored context, or null when there is none with that name. */
export function readBackend(store: ConfigStore, name: string): NamedBackendContext | null {
  const ctx = store.loadContext(checkContextName(name));
  return ctx ? fromTargets(name, name === currentContextName(store), ctx.targets) : null;
}

/** Every stored context. One with a name that does not pass the check is listed as `invalid-name` and stops nothing. */
export function listBackends(store: ConfigStore): BackendContext[] {
  const current = store.loadSettings().currentContext;
  return store.listContexts().flatMap((ctx): BackendContext[] => {
    const name = String(ctx.name);
    try {
      checkContextName(name);
    } catch (err) {
      if (!(err instanceof ContextNameError)) throw err;
      return [{ name, current: name === current, status: 'invalid-name', reason: err.message }];
    }
    return [fromTargets(name, name === current, ctx.targets)];
  });
}

/** Storing other endpoints under the context, or removing it, would drop the session filed there while its API key stays valid. */
export class ContextInUseError extends Error {
  constructor(
    readonly context: string,
    readonly action: 'store' | 'remove' | 'agents',
    readonly agents: string[] = []
  ) {
    super(
      action === 'store'
        ? `The context "${context}" holds a session that was not issued for these endpoints, or credentials another tool stored, so storing them would drop it while its key stays valid. Sign out of "${context}" first, which revokes that key, or store the backend under another name.`
        : action === 'agents'
          ? `The context "${context}" has agents set up with its endpoints (${agents.join(', ')}), and their keys work only there, so its endpoints cannot change. Delete those agents first (agent delete), or store the backend under another name.`
          : agents.length
            ? `The context "${context}" has agents (${agents.join(', ')}) whose keys stay valid after it is gone, with no entry left to remove them by, so it was not removed. Delete those agents first (agent delete), which ends their keys.`
            : `The context "${context}" holds a session, so removing it would drop the session while its API key stays valid. Sign out of "${context}" first, which revokes that key.`
    );
    this.name = 'ContextInUseError';
  }
}

/**
 * Why `config` cannot be stored under `name` now, or null. Credentials filed there must be a session this package
 * wrote, issued for these endpoints; `replacing` takes any session of its own, which a sign-in revokes and replaces.
 * A context whose agents were set up with its endpoints keeps them. The name is checked first, then the agents, then
 * the session: removing an agent needs that sign-in, so the agents must go first.
 */
export function backendConflict(store: ConfigStore, config: BackendConfig, name: string, { replacing = false } = {}): ContextInUseError | null {
  checkContextName(name);
  const stored = readBackend(store, name);
  const agents = stored ? listAgentNames(store, name) : [];
  if (agents.length && (stored.status !== 'complete' || differingPlanes(stored.backend, config).length > 0)) return new ContextInUseError(name, 'agents', agents);
  if (store.getCredentials(name)) {
    const session = loadSession(store, name);
    if (!session || (!replacing && (!session.issuedFor || differingPlanes(session.issuedFor, config).length > 0))) return new ContextInUseError(name, 'store');
  }
  return null;
}

/**
 * Store the endpoints as a context (default name: `contextNameFor`), keeping
 * its current choice and the session filed under that name, which must have
 * been issued for exactly these five endpoints. Throws `ContextInUseError`
 * when it was not, or cannot be shown to be (sign out of that context first),
 * and when agents of the context were set up with other endpoints.
 */
export function addBackend(store: ConfigStore, config: BackendConfig, name: string = contextNameFor(config)): { name: string } {
  const conflict = backendConflict(store, config, name);
  if (conflict) throw conflict;
  writeBackend(store, config, name);
  return { name };
}

/** The context as stored, to put back with `restoreBackend`; null when there is none. */
export type StoredContext = ReturnType<ConfigStore['loadContext']>;

/** Write the endpoints under `name` with no check of what is filed there: for a caller that checked with `backendConflict`. */
export function writeBackend(store: ConfigStore, config: BackendConfig, name: string): void {
  const targets = Object.fromEntries(PLANES.map((plane) => [plane, { endpoint: config[KEY[plane]] }]));
  store.createContext(checkContextName(name), { endpoint: config.apiEndpoint, targets });
}

/** Put back a context `writeBackend` replaced: its old endpoints, or no context when there was none. */
export function restoreBackend(store: ConfigStore, name: string, previous: StoredContext): void {
  if (previous) store.createContext(checkContextName(name), { endpoint: previous.endpoint, targets: previous.targets });
  else store.deleteContext(checkContextName(name));
}

export function selectBackend(store: ConfigStore, name: string): void {
  if (!store.setCurrentContext(checkContextName(name))) {
    const known = listBackends(store).map((ctx) => ctx.name);
    throw new Error(
      `No backend context named "${name}". Known contexts: ${known.join(', ') || '(none)'}. Add the backend first.`
    );
  }
}

/** A named backend environment discovered from the shared Desktop environments.json or well-known local grids. */
export interface EnvironmentProfile {
  name: string;
  label?: string;
  description?: string;
  backend: BackendConfig;
  source: 'environments-file' | 'well-known';
}

const ENVIRONMENTS_FILE = 'environments.json';
const DESKTOP_CONFIG_SUBDIR = 'constructive-desktop';
const ENVIRONMENTS_ENV_VAR = 'CONSTRUCTIVE_ENVIRONMENTS';
const LOCALNET_API_ENDPOINT = 'http://api.localhost/graphql';
const IPV4_TARGET_RE = /^\d{1,3}(?:\.\d{1,3}){3}(?::[^/?#\s]*)?(?:[/?#].*)?$/;
const BARE_LOCALHOST_RE = /^localhost(?::[^/?#\s]*|\/.*)$/i;
const BARE_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::([^/?#\s]*))?(?:\/(?:graphql\/?)?)?$/i;
const SCHEME_PREFIX_RE = /^[a-z][a-z0-9+.-]*:/i;

function shownTarget(raw: string): string {
  return shown(raw).replace(/[?#].*$/, '');
}

function parseEnvironmentEntry(entry: unknown): EnvironmentProfile | null {
  if (!entry || typeof entry !== 'object') return null;
  const { name, label, description, scheme, hostSuffix, port } = entry as Record<string, unknown>;
  if (typeof name !== 'string') return null;
  let checkedName: string;
  try {
    checkedName = checkContextName(name.trim());
  } catch {
    return null;
  }
  if (scheme !== 'http' && scheme !== 'https') return null;
  if (typeof hostSuffix !== 'string' || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(hostSuffix)) return null;
  let portPart = '';
  if (port !== undefined && port !== null) {
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    portPart = `:${port}`;
  }
  const api = `${scheme}://api.${hostSuffix.toLowerCase()}${portPart}/graphql`;
  try {
    const backend = backendFromEndpoints({ api });
    return {
      name: checkedName,
      ...(typeof label === 'string' && label.trim() ? { label: label.trim() } : {}),
      ...(typeof description === 'string' && description.trim() ? { description: description.trim() } : {}),
      backend,
      source: 'environments-file'
    };
  } catch {
    return null;
  }
}

/**
 * Lists named environment profiles from `CONSTRUCTIVE_ENVIRONMENTS`, the shared stash's `environments.json`,
 * and Constructive Desktop's `<config>/constructive-desktop/environments.json`, plus the well-known `localnet` grid.
 */
export function listEnvironmentProfiles(
  store: ConfigStore,
  env: Record<string, string | undefined> = {}
): EnvironmentProfile[] {
  const profiles: EnvironmentProfile[] = [];
  const seen = new Set<string>();
  const explicit = env[ENVIRONMENTS_ENV_VAR]?.trim();
  const configDir = storeDirs(store).config;
  const candidatePaths = explicit
    ? [path.resolve(explicit)]
    : [
      path.join(configDir, ENVIRONMENTS_FILE),
      path.join(configDir, DESKTOP_CONFIG_SUBDIR, ENVIRONMENTS_FILE)
    ];
  for (const filePath of candidatePaths) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      const entries = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { environments?: unknown }).environments)
          ? (parsed as { environments: unknown[] }).environments
          : [];
      for (const entry of entries) {
        const profile = parseEnvironmentEntry(entry);
        if (!profile || seen.has(profile.name)) continue;
        seen.add(profile.name);
        profiles.push(profile);
      }
    } catch {
      // Missing or unreadable environments.json simply leaves other files and built-in/stored contexts.
    }
  }
  if (!seen.has('localnet')) {
    profiles.push({
      name: 'localnet',
      label: 'Localnet',
      description: 'Local Constructive backend on this machine',
      backend: backendFromEndpoints({ api: LOCALNET_API_ENDPOINT }),
      source: 'well-known'
    });
  }
  return profiles;
}

/**
 * Normalizes a shorthand environment target (`localnet`, `example.com`, `app.example.com`, `https://app.example.com`,
 * or `https://api.example.com/graphql`) into a full checked 5-plane `BackendConfig`.
 * Returns `null` when `raw` looks like a plain context name rather than a domain or URL.
 * Throws `EndpointError` when `raw` is empty, malformed, insecure, contains userinfo, or cannot derive planes.
 */
export function normalizeBackendTarget(raw: string): BackendConfig | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new EndpointError(
      'not-a-url',
      'api',
      'The environment target cannot be empty. Pass a stored context name, a domain (for example example.com), localnet, or an API/app URL.'
    );
  }
  if (trimmed.toLowerCase() === 'localnet') {
    return backendFromEndpoints({ api: LOCALNET_API_ENDPOINT });
  }
  if (!trimmed.includes('://') && /^[^/?#\\]*@/.test(trimmed)) {
    throw new EndpointError(
      'userinfo',
      'api',
      `The api endpoint "${shownTarget(trimmed) || '(redacted)'}" has a user name or password in it, which would go to every plane. Remove it; sign in with email and password instead.`
    );
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    const checked = checkedEndpoint('api', trimmed);
    const url = new URL(checked);
    url.search = '';
    url.hash = '';
    const labels = url.hostname.split('.');
    const barePath = url.pathname === '' || url.pathname === '/';
    if (labels[0] === 'app' && labels.length >= 2) {
      url.hostname = `api.${labels.slice(1).join('.')}`;
      url.pathname = '/graphql';
    } else if (labels[0] === 'api' && labels.length >= 2) {
      if (barePath || /^\/graphql\/+$/i.test(url.pathname)) url.pathname = '/graphql';
    } else if (barePath && labels.length >= 2 && !/^\d+(\.\d+){3}$/.test(url.hostname)) {
      url.hostname = `api.${url.hostname}`;
      url.pathname = '/graphql';
    }
    return backendFromEndpoints({ api: url.toString() });
  }
  if (IPV4_TARGET_RE.test(trimmed)) {
    throw new EndpointError(
      'not-derivable',
      'api',
      `Cannot derive the other planes from IP address "${shownTarget(trimmed)}": the five backend planes are derived only from a domain name (such as example.com) or an api.<domain> URL. Give every plane endpoint explicitly with context add.`
    );
  }
  if (BARE_LOCALHOST_RE.test(trimmed)) {
    throw new EndpointError(
      'not-derivable',
      'api',
      `Cannot derive the other planes from "${shownTarget(trimmed)}": bare localhost has no subdomain prefix. Use "localnet" for a local backend, or pass every plane endpoint explicitly with context add.`
    );
  }
  const domainMatch = BARE_DOMAIN_RE.exec(trimmed);
  if (domainMatch) {
    const portStr = domainMatch[1];
    if (portStr !== undefined) {
      if (!/^\d+$/.test(portStr)) {
        throw new EndpointError(
          'not-a-url',
          'api',
          `The environment "${shownTarget(trimmed)}" does not have a valid port. Pass a port between 1 and 65535.`
        );
      }
      const portNum = Number(portStr);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        throw new EndpointError(
          'not-a-url',
          'api',
          `The environment "${shownTarget(trimmed)}" uses port ${portStr}, which is outside the valid range 1-65535.`
        );
      }
    }
    const withoutPath = trimmed.replace(/\/(?:graphql\/?)?$/i, '');
    let probeUrl: URL;
    try {
      probeUrl = new URL(`http://${withoutPath}`);
    } catch {
      throw new EndpointError(
        'not-a-url',
        'api',
        `The environment "${shownTarget(trimmed)}" is not a valid host or URL. Pass a domain such as example.com or an absolute URL such as https://api.example.com/graphql.`
      );
    }
    const hostOnly = probeUrl.hostname.toLowerCase();
    const scheme = isLoopback(probeUrl) ? 'http' : 'https';
    const labels = hostOnly.split('.');
    const apiHost =
      labels[0] === 'api'
        ? hostOnly
        : labels[0] === 'app'
          ? `api.${labels.slice(1).join('.')}`
          : `api.${hostOnly}`;
    const portSuffix = portStr !== undefined ? `:${Number(portStr)}` : '';
    return backendFromEndpoints({ api: `${scheme}://${apiHost}${portSuffix}/graphql` });
  }
  if (/^https?:/i.test(trimmed)) {
    throw new EndpointError(
      'not-a-url',
      'api',
      `The api endpoint "${shownTarget(trimmed)}" is not an absolute URL. Pass one such as https://api.example.com/graphql.`
    );
  }
  if (SCHEME_PREFIX_RE.test(trimmed)) {
    const proto = trimmed.slice(0, trimmed.indexOf(':') + 1).toLowerCase();
    throw new EndpointError(
      'scheme',
      'api',
      `The api endpoint "${shownTarget(trimmed)}" uses ${proto}, but only http and https are supported. Pass an http or https URL.`
    );
  }
  if (isContextName(trimmed.toLowerCase())) return null;
  throw new EndpointError(
    'not-a-url',
    'api',
    `The environment "${shownTarget(trimmed)}" is not a valid context name, domain, or URL. Pass a stored context name, a domain (for example example.com), localnet, or an API/app URL.`
  );
}

export type ResolvedEnvironmentTarget =
  | { kind: 'existing'; name: string }
  | { kind: 'resolved'; name: string; backend: BackendConfig; source: 'environments-file' | 'well-known' | 'shorthand' }
  | { kind: 'not-found' };

/**
 * Resolves a human-friendly target for `env set` / `context use`:
 * 1. An existing stored context name (case-insensitive, with optional `--name` alias copy),
 * 2. A profile name from shared `environments.json` or the well-known `localnet` grid,
 * 3. A bare domain or URL shorthand (`example.com`, `https://app.example.com`, `https://api.example.com/graphql`).
 */
export function resolveEnvironmentTarget(
  store: ConfigStore,
  raw: string,
  options: { name?: string; env?: Record<string, string | undefined> } = {}
): ResolvedEnvironmentTarget {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new EndpointError(
      'not-a-url',
      'api',
      'The environment target cannot be empty. Pass a stored context name, a domain (for example example.com), localnet, or an API/app URL.'
    );
  }
  const alias = options.name ? checkContextName(options.name) : undefined;
  const lowered = trimmed.toLowerCase();
  if (isContextName(lowered)) {
    const existing = readBackend(store, lowered);
    if (existing) {
      if (!alias || alias === lowered) return { kind: 'existing', name: lowered };
      if (existing.status === 'complete') {
        return { kind: 'resolved', name: alias, backend: existing.backend, source: 'shorthand' };
      }
      if (existing.status === 'incomplete') {
        throw new EndpointError(
          'not-derivable',
          existing.missing[0] ?? 'api',
          `The stored context "${lowered}" is incomplete (missing ${existing.missing.join(', ')}), so it cannot be copied to "${alias}". Repair "${lowered}" first or pass a full domain/URL.`
        );
      }
      throw new EndpointError(
        'not-a-url',
        existing.plane,
        `The stored context "${lowered}" has an invalid ${existing.plane} endpoint (${existing.problem}), so it cannot be copied to "${alias}". Repair "${lowered}" first.`
      );
    }
  }
  const profile = listEnvironmentProfiles(store, options.env).find((entry) => entry.name === lowered);
  if (profile) {
    return { kind: 'resolved', name: alias ?? profile.name, backend: profile.backend, source: profile.source };
  }
  const backend = normalizeBackendTarget(trimmed);
  if (backend) {
    return { kind: 'resolved', name: alias ?? contextNameFor(backend), backend, source: 'shorthand' };
  }
  return { kind: 'not-found' };
}

/**
 * Delete a context. Throws `ContextInUseError` while agents are stored under it (`removeAgent` first, which needs the
 * sign-in), then while a session is filed under it (`signOut` first, which revokes its key).
 */
export function removeBackend(store: ConfigStore, name: string): boolean {
  const agents = listAgentNames(store, checkContextName(name));
  if (agents.length) throw new ContextInUseError(name, 'remove', agents);
  if (store.getCredentials(name)) throw new ContextInUseError(name, 'remove');
  return store.deleteContext(name);
}

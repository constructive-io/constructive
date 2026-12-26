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
  platformEndpoints?: Partial<Record<OptionalPlatformPlane, string>>;
  siteOrigin?: string;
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
export type BackendConfig = Readonly<Omit<{ [K in keyof BackendEndpoints]: Endpoint }, 'platformEndpoints' | 'siteOrigin'>> & {
  readonly platformEndpoints?: Partial<Record<OptionalPlatformPlane, Endpoint>>;
  readonly siteOrigin?: string;
};

export const PLANES = ['api', 'auth', 'modules', 'agent', 'compute'] as const;
export type Plane = (typeof PLANES)[number];
export const OPTIONAL_PLATFORM_PLANES = ['admin', 'usage', 'storage', 'objects', 'config', 'remote'] as const;
export type OptionalPlatformPlane = (typeof OPTIONAL_PLATFORM_PLANES)[number];
export const PLATFORM_PLANES = [...PLANES, ...OPTIONAL_PLATFORM_PLANES] as const;
export type PlatformPlane = (typeof PLATFORM_PLANES)[number];

const KEY: Record<Plane, Exclude<keyof BackendConfig, 'platformEndpoints' | 'siteOrigin'>> = {
  api: 'apiEndpoint',
  auth: 'authEndpoint',
  modules: 'modulesEndpoint',
  agent: 'agentEndpoint',
  compute: 'computeEndpoint'
};

export function planeEndpoint(config: BackendEndpoints, plane: PlatformPlane): string | undefined {
  return (OPTIONAL_PLATFORM_PLANES as readonly string[]).includes(plane)
    ? config.platformEndpoints?.[plane as OptionalPlatformPlane]
    : config[KEY[plane as Plane]];
}

/** The planes whose endpoints differ, compared exactly (no case or slash folding). */
export function differingPlanes(a: BackendEndpoints, b: BackendEndpoints): PlatformPlane[] {
  return [
    ...PLANES.filter((plane) => planeEndpoint(a, plane) !== planeEndpoint(b, plane)),
    ...OPTIONAL_PLATFORM_PLANES.filter((plane) => a.platformEndpoints?.[plane] !== b.platformEndpoints?.[plane])
  ];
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

export type EndpointProblem = 'not-a-url' | 'scheme' | 'insecure' | 'userinfo' | 'unsafe-url' | 'missing-endpoint';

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
  raw = raw.split(/[?#]/, 1)[0];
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
    url.search = '';
    url.hash = '';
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
    throw new EndpointError('not-a-url', plane, `The ${plane} endpoint "${shown(endpoint) || '(empty)'}" is not an absolute URL. Supply its full URL.`);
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
  if (url.hostname.endsWith('.') || /[?#]/.test(endpoint)) {
    throw new EndpointError('unsafe-url', plane, `The ${plane} endpoint cannot use a trailing-dot hostname, query string, or fragment.`);
  }
  return endpoint as Endpoint;
}

/** Five required platform endpoints and any explicit optional targets. */
export function checkedBackend(endpoints: BackendEndpoints): BackendConfig {
  const given = Object.fromEntries(PLANES.map((plane) => [plane, endpoints[KEY[plane]]]));
  return backendFromEndpoints({ ...endpoints.platformEndpoints, ...given, api: endpoints.apiEndpoint, siteOrigin: endpoints.siteOrigin });
}

export function backendFromEndpoints(endpoints: { api: string; siteOrigin?: string } & Partial<Record<Exclude<(typeof PLATFORM_PLANES)[number], 'api'>, string>>): BackendConfig {
  const core = Object.fromEntries(PLANES.map((plane) => {
    const endpoint = endpoints[plane];
    if (endpoint === undefined) throw new EndpointError('missing-endpoint', plane, `The backend has no configured ${plane} endpoint. Supply its exact URL.`);
    return [KEY[plane], checkedEndpoint(plane, endpoint)];
  }));
  const platformEndpoints = Object.fromEntries(OPTIONAL_PLATFORM_PLANES.flatMap((plane) => {
    const endpoint = endpoints[plane];
    return endpoint === undefined ? [] : [[plane, checkedEndpoint('api', endpoint)]];
  }));
  const siteOrigin = endpoints.siteOrigin === undefined ? undefined : new URL(checkedEndpoint('auth', endpoints.siteOrigin)).origin;
  return { ...core, ...(Object.keys(platformEndpoints).length ? { platformEndpoints } : {}), ...(siteOrigin ? { siteOrigin } : {}) } as BackendConfig;
}

/** The API host is the default context name when a name is not supplied. */
export function contextNameFor(config: BackendEndpoints): string {
  const { host: raw } = new URL(config.apiEndpoint);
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
    const endpoints = Object.fromEntries(PLATFORM_PLANES.flatMap((plane) => targets[plane]?.endpoint ? [[plane, targets[plane].endpoint]] : []));
    const backend = backendFromEndpoints({ ...endpoints, api: targets.api.endpoint, siteOrigin: targets.site?.endpoint });
    return { name, current, status: 'complete', backend };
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
  const targets = Object.fromEntries(PLANES.map((plane) => [plane, { endpoint: config[KEY[plane]] }] as const)) as Record<string, { endpoint: string }>;
  for (const plane of OPTIONAL_PLATFORM_PLANES) {
    const endpoint = config.platformEndpoints?.[plane];
    if (endpoint) targets[plane] = { endpoint };
  }
  if (config.siteOrigin) targets.site = { endpoint: config.siteOrigin };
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

/** A named backend environment discovered from the shared environments.json. */
export interface EnvironmentProfile {
  name: string;
  label?: string;
  description?: string;
  backend: BackendConfig;
  source: 'environments-file';
}

const ENVIRONMENTS_FILE = 'environments.json';
const DESKTOP_CONFIG_SUBDIR = 'constructive-desktop';
const ENVIRONMENTS_ENV_VAR = 'CONSTRUCTIVE_ENVIRONMENTS';
function parseEnvironmentEntry(entry: unknown): EnvironmentProfile | null {
  if (!entry || typeof entry !== 'object') return null;
  const { name, label, description, endpoints, siteOrigin } = entry as Record<string, unknown>;
  if (typeof name !== 'string' || !endpoints || typeof endpoints !== 'object') return null;
  try {
    const checkedName = checkContextName(name.trim());
    const urls = endpoints as Record<string, unknown>;
    const given = Object.fromEntries(PLATFORM_PLANES.flatMap((plane) => typeof urls[plane] === 'string' ? [[plane, urls[plane]]] : []));
    const backend = backendFromEndpoints({ ...given, api: typeof urls.api === 'string' ? urls.api : '', ...(typeof siteOrigin === 'string' ? { siteOrigin } : {}) });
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

/** Lists profiles with explicit endpoints from the shared environments.json files. */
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
      // Missing or unreadable environments.json leaves other files and stored contexts.
    }
  }
  return profiles;
}

export type ResolvedEnvironmentTarget =
  | { kind: 'existing'; name: string }
  | { kind: 'resolved'; name: string; backend: BackendConfig; source: 'environments-file' | 'stored-context' }
  | { kind: 'not-found' };

/**
 * Resolves a human-friendly target for `env set` / `context use`:
 * 1. An existing stored context name (case-insensitive, with optional `--name` alias copy),
 * 2. A profile name from shared `environments.json`.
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
      'The environment target cannot be empty. Pass a stored context or profile name.'
    );
  }
  const alias = options.name ? checkContextName(options.name) : undefined;
  const lowered = trimmed.toLowerCase();
  if (isContextName(lowered)) {
    const existing = readBackend(store, lowered);
    if (existing) {
      if (!alias || alias === lowered) return { kind: 'existing', name: lowered };
      if (existing.status === 'complete') {
        return { kind: 'resolved', name: alias, backend: existing.backend, source: 'stored-context' };
      }
      if (existing.status === 'incomplete') {
        throw new EndpointError(
          'missing-endpoint',
          existing.missing[0] ?? 'api',
          `The stored context "${lowered}" is incomplete (missing ${existing.missing.join(', ')}), so it cannot be copied to "${alias}". Repair "${lowered}" first.`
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

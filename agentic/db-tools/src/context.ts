import type { PlanAgent, ToolFailure, ToolFailureCode } from '@agentic-kit/harness';
import { api, auth, modules } from '@constructive-io/sdk';

import { createDataTokenExpiryPolicy, type DataTokenExpiryPolicy } from './data-token-expiry';
import { phantomFailure, probeDatabase, probeDatabaseDataPlane, type UnreachableCause } from './db-probe';
import { failureFromError, failureFromErrors, failureText, invalidBinding, NEW_DATABASE, noBackendFailure, signedOutFailure } from './failure';
import { statusAdapter } from './graphql-http';
import {
  DEFAULT_DATA_TOKEN_SKEW_MS,
  getHost,
  type HostBackendConfig,
  type PreviewToken,
  readAccount,
  readBackendConfig,
  replaceCall,
  reprovisionAdvice,
  type ToolsHost,
} from './host';
import { readProjectBinding } from './project-binding';
import { isDatabaseName, isEndpoint, isUuid, PROJECT_FILE } from './project-file';
import type { ProjectApi } from './project-store';
import { endpointMissingHint } from './run-codegen/endpoints';

export type ApiClient = ReturnType<typeof api.createClient>;
export type ModulesClient = ReturnType<typeof modules.createClient>;

export type ProjectContext = {
  api: ApiClient;
  modules: ModulesClient;
  databaseId: string;
  schemaId: string;
  ownerId: string | undefined;
  /** The signed-in account every control-plane request is made as, and its email when the host gives it. */
  accountUserId: string;
  accountEmail?: string;
  accountAgent?: PlanAgent;
  /** The host's api endpoint: every control-plane request goes there, whatever an injected context pins. */
  controlApiEndpoint: string;
  apiEndpoint: string;
  modulesEndpoint: string;
  databaseName: string;
  /** The network context a folder binding resolved through; absent for an injected context. */
  network?: string;
  accessToken?: string;
  // Per-DB data/CRUD endpoint (api-<db>.<domain>). Empty when DATABASE_NAME is
  // absent — record tools need it; schema tools use `api` and ignore it.
  dataEndpoint: string;
  // The database's schema hash as the binding probe read it; it changes on
  // every schema change. Undefined on a backend that doesn't serve it.
  hash?: string;
};

export type ProjectContextFailureCode =
  | 'not-bound'
  | 'no-backend'
  | 'missing-credentials'
  | 'db-missing'
  | 'db-suspended'
  | 'account-mismatch'
  | 'backend-unreachable'
  | 'schema-unresolved'
  | 'failed';

export type ResolveResult = {
  context: ProjectContext | null;
  reason: string;
  code?: ProjectContextFailureCode;
  /** Why the backend couldn't answer, with code 'backend-unreachable'. */
  cause?: UnreachableCause;
  /**
   * Why there is no context, for a tool to report as is; present exactly when
   * `context` is null. `reason` is its text. Its code is `signed-out` where
   * `code` says a missing or rejected account credential less directly.
   */
  failure?: ToolFailure;
};

type Why = Omit<ToolFailure, 'code'> & { code?: ToolFailureCode };

// The failure's code is `code` unless `why.code` names a more precise one.
function unresolved(code: ProjectContextFailureCode, why: Why, cause?: UnreachableCause): ResolveResult {
  const failure: ToolFailure = { ...why, code: why.code ?? code };
  return { context: null, reason: failureText(failure), code, ...(cause ? { cause } : {}), failure };
}

// The project values pi needs, and where they come from. A project folder
// carries its binding in `.constructive/project.json`; a headless host — a
// container, a Job, CI — injects these values without writing them into a git clone.
export const CONTEXT_ENV_KEYS = [
  'ACCESS_TOKEN',
  'DATABASE_ID',
  'DATABASE_NAME',
  'OWNER_ID',
  // The control api endpoint of the backend the injected key belongs to. It is
  // a pin for the DATA plane alone: control-plane requests never leave the
  // host's backend, and the account bearer never goes to a pin.
  'API_ENDPOINT',
] as const;

export type ContextEnvKey = (typeof CONTEXT_ENV_KEYS)[number];

/** Prefix for injected variables: `ACCESS_TOKEN` is far too generic to claim in
 *  a shared process environment, `CONSTRUCTIVE_ACCESS_TOKEN` is not. Both
 *  spellings resolve, prefixed winning. */
export const CONTEXT_ENV_PREFIX = 'CONSTRUCTIVE_';

/** Values keyed by name, or a lookup function (a host with a secret store). */
export type ContextSource =
  | Record<string, string | undefined>
  | ((name: string) => string | undefined);

const lookup = (source: ContextSource): ((name: string) => string | undefined) =>
  typeof source === 'function' ? source : (name) => source[name];

const readContextValue = (source: ContextSource, key: ContextEnvKey): string | undefined => {
  const get = lookup(source);
  const value = get(`${CONTEXT_ENV_PREFIX}${key}`) ?? get(key);
  return value ? value : undefined;
};

/** Use the process environment (or any injected record) as the source. */
export function fromEnvironment(
  environment: Record<string, string | undefined> = process.env,
): ContextSource {
  return environment;
}

/** The value checks of an injected context: a value that is not of its form is never used, sent or shown. */
const CONTEXT_FORMS: Partial<Record<ContextEnvKey, (value: string) => boolean>> = {
  DATABASE_ID: isUuid,
  OWNER_ID: isUuid,
  DATABASE_NAME: isDatabaseName,
  API_ENDPOINT: isEndpoint,
};

const invalidContextKeys = (env: Record<ContextEnvKey, string | undefined>): string[] =>
  Object.entries(CONTEXT_FORMS).flatMap(([key, valid]) => (env[key as ContextEnvKey] && !valid(env[key as ContextEnvKey]!) ? [key] : []));

export type ResolveOptions = {
  /** Which plane the context is for. Ownership gates the control plane only:
   *  schema editing and provisioning act under the signed-in account, so a
   *  foreign-owned binding is blocked ('account-mismatch'). The data plane
   *  (real rows via app end-user tokens) never checks desktop-account
   *  ownership — a live foreign-owned database serves data fine, exactly as
   *  the app itself does in the Preview. */
  plane?: 'control' | 'data';
};

/**
 * Resolve the project context from injected values, or from a project folder.
 *
 * Passing a `cwd` string reads the binding in `<cwd>/.constructive/project.json`
 * and authenticates through the host. That file names no endpoint and holds no
 * token: every request goes to the host's backend.
 * Headless hosts pass values instead: `fromEnvironment()` for a container or
 * Job, an explicit record for anything else.
 */
export async function resolveProjectContext(
  input: string | ContextSource,
  options: ResolveOptions = {},
): Promise<ResolveResult> {
  let env: Record<ContextEnvKey, string | undefined>;
  let endpointNetwork: string | null | undefined;
  let boundApi: ProjectApi | undefined;
  // A directory with no binding is reported only to someone signed in, as main does: the sign-in is checked first.
  let deferredBindingFailure: Why | undefined;
  const host = getHost();
  if (typeof input === 'string') {
    let store;
    try {
      store = host.projectStore?.();
    } catch (err) {
      return unresolved('failed', { message: `Could not read the shared project store: ${err instanceof Error ? err.message : String(err)}` });
    }
    endpointNetwork = host.endpointNetwork?.();
    env = { ACCESS_TOKEN: undefined, API_ENDPOINT: undefined, DATABASE_ID: undefined, DATABASE_NAME: undefined, OWNER_ID: undefined };
    if (!store || !endpointNetwork) {
      deferredBindingFailure = {
        message: 'No network context and shared project store are available, so the database link of this directory cannot be resolved.',
        hint: 'Choose a backend context, then retry.',
        calls: [NEW_DATABASE],
      };
    } else {
      const binding = await readProjectBinding(input, endpointNetwork, store);
      if (binding.kind === 'failed') {
        if (binding.failure.code === 'not-bound') {
          deferredBindingFailure = { ...binding.failure, calls: [NEW_DATABASE] };
        } else {
          return unresolved(binding.failure.code === 'missing-credentials' ? 'missing-credentials' : 'failed', { ...binding.failure, calls: [NEW_DATABASE] });
        }
      } else {
        boundApi = binding.value.api;
        env = { ACCESS_TOKEN: undefined, API_ENDPOINT: undefined, DATABASE_ID: binding.value.databaseId, DATABASE_NAME: undefined, OWNER_ID: undefined };
      }
    }
  } else {
    env = Object.fromEntries(CONTEXT_ENV_KEYS.map((key) => [key, readContextValue(input, key)])) as Record<ContextEnvKey, string | undefined>;
    const invalid = invalidContextKeys(env);
    if (invalid.length) return unresolved('missing-credentials', invalidBinding(invalid, 'the injected project context'));
    if (!env.ACCESS_TOKEN || !env.DATABASE_ID) {
      return unresolved('missing-credentials', {
        message: `Missing ${CONTEXT_ENV_PREFIX}ACCESS_TOKEN or ${CONTEXT_ENV_PREFIX}DATABASE_ID from the injected project context.`,
      });
    }
  }
  const accessToken = env.ACCESS_TOKEN;
  const databaseId = env.DATABASE_ID;

  // An injected pin wins for the DATA plane (the access key belongs to whatever
  // backend the host injected it for); otherwise the host's backend config,
  // the only endpoint source of a project folder.
  const backendRead = readBackendConfig(host);
  if (backendRead.kind === 'failed') return unresolved('no-backend', backendRead.failure);
  const backend = backendRead.value;
  const controlApiEndpoint = backend?.apiEndpoint;
  const controlModulesEndpoint = backend?.modulesEndpoint;

  // The whole control plane (binding probe, schema resolution, blueprint/schema
  // tools) authenticates with the ACCOUNT bearer: the platform api rejects
  // per-database keys, so the project ACCESS_TOKEN can never act on metaschema
  // surfaces. An explicitly injected key stays in the context for the data plane only.
  // The bearer is only ever sent to the app-configured backend, never to an
  // injected pin.
  const accountRead = await readAccount(host, backend);
  if (accountRead.kind === 'failed') return unresolved('missing-credentials', accountRead.failure);
  const account = accountRead.value;
  const accountBearer = account?.apiKey ?? account?.accessToken;
  if (!accountBearer) {
    const signedOut = signedOutFailure(host.signInHint);
    const signedOutDatabaseName = env.DATABASE_NAME || boundApi?.name || '';
    const appUser = databaseId ? await host.previewToken?.({ databaseId, databaseName: signedOutDatabaseName })?.catch((): null => null) : null;
    if (!appUser) return unresolved('missing-credentials', signedOut);
    const app = signedOutDatabaseName ? `the app ${signedOutDatabaseName}` : 'the app of this database';
    return unresolved('missing-credentials', {
      ...signedOut,
      message: `No one is signed in to a Constructive account. A user is signed in to ${app}, but that sign-in cannot find the app's database: only the account sign-in can.`,
    });
  }
  // Binding a directory needs a sign-in, so a directory with no binding is reported only to someone signed in.
  if (!databaseId) {
    return unresolved('not-bound', deferredBindingFailure ?? {
      message: `This directory is not bound to a database yet (no binding in ${PROJECT_FILE}).`,
      hint: 'Create or bind a database for this directory (the person approves it), then retry.',
      calls: [NEW_DATABASE],
    });
  }
  if (!controlApiEndpoint || !controlModulesEndpoint) {
    return unresolved('no-backend', noBackendFailure(host.signInHint));
  }
  const controlHeaders = { Authorization: `Bearer ${accountBearer}` };

  const apiClient = api.createClient({ adapter: statusAdapter(controlApiEndpoint, controlHeaders) });

  // Always probe the bound database — the DATABASE_ID stamp proves it WAS
  // bound, never that the database still exists (backend refresh, deletion,
  // revoked key). The probe is the single source of binding health.
  const probe = await probeDatabase({
    endpoint: controlApiEndpoint,
    bearer: accountBearer,
    databaseId,
    signInHint: host.signInHint,
  });
  if (probe.status === 'unreachable') {
    return unresolved(
      'backend-unreachable',
      unreachableFailure(controlApiEndpoint, probe.cause, probe.detail),
      probe.cause,
    );
  }
  if (probe.status === 'missing') {
    return unresolved('db-missing', {
      message: `The database this project is bound to (ID ${databaseId}) no longer exists on this backend, or this account lost access to it.`,
      hint: reprovisionAdvice(host),
      ...replaceCall(host),
    });
  }

  // Schemas are account-scoped: a live binding under a different account is
  // never shown in the Schemas tab or written to by the agent. The project's
  // local blueprint survives account changes, so recovery is a reprovision
  // under the signed-in account. Owner truth comes from the probe (backend),
  // not the source's stamp. Data-plane resolution skips this gate — see
  // ResolveOptions.
  const sessionUserId = account?.userId;
  if (
    options.plane !== 'data' &&
    probe.ownerId &&
    sessionUserId &&
    probe.ownerId !== sessionUserId
  ) {
    return unresolved('account-mismatch', {
      message: `The database this project is bound to (ID ${databaseId}) was provisioned under a different account than the one signed in.`,
      hint: reprovisionAdvice(host),
      ...replaceCall(host),
    });
  }

  // A suspended database still holds its data, so it is never a reason to
  // reprovision: nothing can read or change it until the hold is lifted.
  if (probe.status === 'suspended') {
    const why = probe.suspendedReason ? ` (${probe.suspendedReason})` : '';
    return unresolved('db-suspended', {
      message: `The database this project is bound to (ID ${databaseId}) is suspended${why} since ${probe.suspendedAt}. Its data is kept, but nothing can read or change it until the suspension is lifted.`,
    });
  }

  const databaseName = env.DATABASE_NAME || probe.name || '';
  const ownerId = probe.ownerId || env.OWNER_ID || undefined;
  let dataEndpoint = '';
  if (boundApi) {
    // The endpoints come straight out of the project entry: the apis entry of the selected network is the binding,
    // and its cached endpoints are all a build or a data-plane call reads.
    const target = boundApi.endpoints.find((endpoint) => endpoint.name === 'app')?.url ?? '';
    if (target && !backendEndpointTarget(target, backend)) {
      return unresolved('failed', {
        message: `The project entry for database ${databaseId} targets ${target}, which is not an endpoint of this backend. Nothing was sent to it.`,
        hint: host.endpointMissingHint ?? endpointMissingHint,
      });
    }
    if (!target && options.plane === 'data') {
      return unresolved('not-bound', {
        message: `The project entry for database ${databaseId} on the "${endpointNetwork}" network has no cached app endpoint.`,
        hint: host.endpointMissingHint ?? endpointMissingHint,
      });
    }
    dataEndpoint = target;
  } else if (databaseName) {
    // An injected context has no project folder and no app entry. Its data
    // plane is the documented local derivation — the per-database vhost of the
    // control api endpoint (api.example.com becomes api-<db>.example.com) — of
    // the endpoint pin when the source carries one, since the injected key
    // belongs to that backend, and of the host's backend otherwise. No request
    // is made for it.
    dataEndpoint = deriveSubdomainEndpoint(env.API_ENDPOINT ?? controlApiEndpoint, `api-${databaseName}`);
  }

  const schema = await resolveSchemaId(apiClient, databaseId, dataEndpoint || undefined);
  if ('failure' in schema) return unresolved('schema-unresolved', schema.failure);
  const schemaId = schema.id;

  return {
    context: {
      api: apiClient,
      modules: modules.createClient({ adapter: statusAdapter(controlModulesEndpoint, controlHeaders) }),
      databaseId,
      schemaId,
      ownerId,
      accountUserId: account.userId,
      ...(account.email ? { accountEmail: account.email } : {}),
      ...(account.agent ? { accountAgent: account.agent } : {}),
      controlApiEndpoint,
      apiEndpoint: controlApiEndpoint,
      modulesEndpoint: controlModulesEndpoint,
      databaseName,
      ...(typeof input === 'string' && endpointNetwork ? { network: endpointNetwork } : {}),
      ...(accessToken ? { accessToken } : {}),
      dataEndpoint,
      hash: probe.hash,
    },
    reason: '',
  };
}

function unreachableFailure(endpoint: string, cause: UnreachableCause, detail: string): ToolFailure {
  switch (cause) {
  case 'auth':
    // The probe's detail says the credential was rejected and how to sign in.
    return {
      code: 'signed-out',
      message: `Could not check the bound database on the Constructive backend at ${endpoint}: ${detail}`,
    };
  case 'error':
    return {
      code: 'backend-error',
      message: `The Constructive backend at ${endpoint} answered with an error while checking the bound database (${detail}).`,
      hint: "Retry; if it keeps failing, check the backend's logs.",
      retryable: true,
    };
  case 'server':
    return {
      code: 'backend-error',
      message: `The Constructive backend at ${endpoint} is failing (${detail}).`,
      hint: "Retry later; if it keeps failing, tell the backend's operator.",
      retryable: true,
    };
  case 'rate-limited':
    return {
      code: 'rate-limited',
      message: `The Constructive backend at ${endpoint} is limiting how many requests it takes (${detail}).`,
      hint: 'Wait, as long as the message says when the backend gave a time, then try again.',
      retryable: true,
    };
  default:
    return {
      code: 'backend-unreachable',
      message: `Could not reach the Constructive backend at ${endpoint} (${detail}).`,
      hint: 'Check it is running, then retry.',
      retryable: true,
    };
  }
}

function appSignedOut(context: ProjectContext, host: ToolsHost, why?: string): DataTokenResult {
  const failure: ToolFailure = {
    code: 'app-signed-out',
    message: why ?? `There is no usable sign-in to ${context.databaseName ? `the app ${context.databaseName}` : 'the app of this database'}, and the record tools act as a user signed in to it.`,
    hint: host.appSignInHint ?? 'Sign in from the Sheets tab, or open the Preview and sign in to your app, then try again.',
  };
  return { reason: failureText(failure), failure };
}

/**
 * When the access token of an app sign-in ends (an hour from now when it does not say), and whether the record tools
 * still act as it: only while more than `skewMs` of it is left.
 */
export function appTokenExpiry(accessTokenExpiresAt: string | undefined, skewMs = DEFAULT_DATA_TOKEN_SKEW_MS): { expiresAt: number; usable: boolean } {
  return previewExpiry(accessTokenExpiresAt, createDataTokenExpiryPolicy({ skewMs }));
}

function previewExpiry(accessTokenExpiresAt: string | undefined, policy: DataTokenExpiryPolicy): { expiresAt: number; usable: boolean } {
  const now = policy.now();
  const parsed = accessTokenExpiresAt ? Date.parse(accessTokenExpiresAt) : NaN;
  const expiresAt = Number.isNaN(parsed) ? now + 60 * 60 * 1000 : parsed;
  return { expiresAt, usable: !policy.isExpired(expiresAt, now) };
}

/** A token, or the `reason` and `failure` that say why there is none. */
export type DataTokenResult = { token?: string; userId?: string; email?: string; reason?: string; failure?: ToolFailure };

// Resolve a data-plane token for record operations: serve the broker's active
// account while valid, otherwise harvest the token the user created by signing
// into their app in the Preview and adopt it into the broker. Also returns the
// signed-in user's id (used to scope rows by entityId). Returns a reason (no
// token) when neither source has a valid token — the caller surfaces a sign-in
// prompt.
export async function resolveDataToken(context: ProjectContext): Promise<DataTokenResult> {
  const host = getHost();
  const broker = host.dataAuthBroker;
  const active = broker?.getActiveToken(context.databaseId);
  if (active) return { token: active.token, userId: active.userId, email: active.email };

  if (!host.previewToken) return appSignedOut(context, host);
  const isCurrent = broker?.captureScope?.();
  let preview: PreviewToken | null = null;
  try {
    preview = await host.previewToken({ databaseId: context.databaseId, databaseName: context.databaseName });
  } catch (err) {
    return appSignedOut(context, host, `Could not read the app sign-in: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!preview || isCurrent?.() === false) return appSignedOut(context, host);
  if (broker?.isInvalidToken(context.databaseId, preview.accessToken)) return appSignedOut(context, host);

  const policy = broker?.expiryPolicy ?? host.dataTokenExpiryPolicy
    ?? createDataTokenExpiryPolicy({ skewMs: host.dataTokenSkewMs ?? DEFAULT_DATA_TOKEN_SKEW_MS });
  const { expiresAt, usable } = previewExpiry(preview.accessTokenExpiresAt, policy);
  if (!usable || isCurrent?.() === false) return appSignedOut(context, host);

  broker?.adoptToken(context.databaseId, {
    userId: preview.userId,
    email: preview.email,
    token: preview.accessToken,
    expiresAt,
    origin: 'harvest',
  });
  if (isCurrent && (!isCurrent() || broker?.getActiveToken(context.databaseId)?.token !== preview.accessToken)) {
    return appSignedOut(context, host);
  }
  return { token: preview.accessToken, userId: preview.userId, email: preview.email };
}

const isIpHost = (hostname: string): boolean => /^\d+(\.\d+){3}$/.test(hostname) || hostname.includes(':');

/**
 * Whether `host` is a first-label sibling of `baseHost` — what deriveSubdomainEndpoint can produce:
 * one non-empty label in place of the base's first, the rest of the host unchanged. IP and apex
 * (single-label) bases never expand: no label swap of them is a host of the same backend.
 */
function isSiblingHost(host: string, baseHost: string): boolean {
  if (isIpHost(baseHost)) return false;
  const labels = baseHost.split('.');
  if (labels.length < 2) return false;
  const suffix = labels.slice(1).join('.');
  if (!host.endsWith(`.${suffix}`)) return false;
  const first = host.slice(0, host.length - suffix.length - 1);
  return first.length > 0 && !first.includes('.');
}

/**
 * Whether a stored endpoint URL may ever receive a token, given the host's backend config:
 * plain http/https, no userinfo, no trailing-dot host, no query or fragment (a derivation strips them),
 * and either a configured backend endpoint exactly or a sibling host of one with the same scheme, port
 * and path — the shape of `graphqlTarget` in desktop. Anything else is foreign: a rewritten or tampered
 * app context must never send a bearer where the host did not put it.
 */
export function backendEndpointTarget(candidate: string, backend: HostBackendConfig | null | undefined): boolean {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.hostname.endsWith('.')) return false;
  if (url.search || url.hash) return false;
  const configured = [backend?.apiEndpoint, backend?.authEndpoint, backend?.modulesEndpoint, backend?.agentEndpoint, backend?.computeEndpoint].filter((endpoint): endpoint is string => Boolean(endpoint));
  for (const endpoint of configured) {
    let base: URL;
    try {
      base = new URL(endpoint);
    } catch {
      continue;
    }
    const same = url.protocol === base.protocol && url.port === base.port && url.pathname === base.pathname;
    if (same && url.hostname === base.hostname) return true;
    if (same && isSiblingHost(url.hostname, base.hostname)) return true;
  }
  return false;
}

// Per-DB endpoints are deterministic on the provisioning subdomain (= DATABASE_NAME):
// each plane swaps the first host label of its control-plane endpoint
// (e.g. api.example.com -> api-myapp.example.com, auth.example.com -> auth-myapp.example.com).
export function deriveSubdomainEndpoint(baseEndpoint: string, firstLabel: string): string {
  try {
    const url = new URL(baseEndpoint);
    const labels = url.hostname.split('.');
    labels[0] = firstLabel;
    url.hostname = labels.join('.');
    // A derived endpoint never carries credentials or one-off state of the URL it came from.
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

// The backend hierarchy is org -> db -> tables; the owning org is the auth-plane
// user the database's ownerId points at. Best-effort display lookup only —
// binding health never depends on it. Authenticates with the account bearer
// against the app-configured auth endpoint (the platform rejects per-database
// keys, and the bearer never goes to an injected pin).
// The bearer goes only to an auth plane the host names, or to the one an `api.` host implies (api.x -> auth.x):
// any other host would be a guess.
function derivedAuthEndpoint(apiEndpoint: string | undefined): string | undefined {
  if (!apiEndpoint) return undefined;
  try {
    if (new URL(apiEndpoint).hostname.split('.')[0] !== 'api') return undefined;
  } catch {
    return undefined;
  }
  return deriveSubdomainEndpoint(apiEndpoint, 'auth') || undefined;
}

export async function resolveOrgName(ownerId: string): Promise<string | undefined> {
  try {
    const host = getHost();
    const config = host.backendConfig();
    const accountRead = await readAccount(host, config);
    if (accountRead.kind === 'failed') return undefined;
    const account = accountRead.value;
    const bearer = account?.apiKey ?? account?.accessToken;
    if (!bearer) return undefined;
    const authEndpoint = config?.authEndpoint ?? derivedAuthEndpoint(config?.apiEndpoint);
    if (!authEndpoint) return undefined;
    const client = auth.createClient({ adapter: statusAdapter(authEndpoint, { Authorization: `Bearer ${bearer}` }) });
    const result = await client.user
      .findMany({
        select: { displayName: true, username: true },
        where: { id: { equalTo: ownerId } },
      })
      .execute();
    if (!result.ok) return undefined;
    const node = (result.data.users?.nodes ?? [])[0];
    return node?.displayName || node?.username || undefined;
  } catch {
    return undefined;
  }
}

// `name` is the logical schema name, identical on every backend; the physical
// (possibly hashed) name is `schemaName`.
async function resolveSchemaId(
  apiClient: ApiClient,
  databaseId: string,
  dataEndpoint?: string,
): Promise<{ id: string } | { failure: ToolFailure }> {
  // The answer's code decides (a sign-in that ended is signed-out); an answer no code explains is this step's.
  const action = `Could not query the app_public schema for database ${databaseId}`;
  const queryFailed = (failure: ToolFailure): { failure: ToolFailure } => ({
    failure: failure.code === 'failed' ? { ...failure, code: 'schema-unresolved' } : failure,
  });
  let result;
  try {
    result = await apiClient.schema
      .findMany({
        select: { id: true, name: true },
        where: { databaseId: { equalTo: databaseId }, name: { equalTo: 'app_public' } },
      })
      .execute();
  } catch (err) {
    return queryFailed(failureFromError(err, action));
  }

  if (!result.ok) return queryFailed(failureFromErrors(result.errors ?? [], action));

  const appPublic = (result.data.schemas?.nodes ?? []).find((s) => s?.name === 'app_public');
  if (!appPublic?.id) return { failure: phantomFailure(databaseId) };
  // The platform's schema rows are metadata: a physical drop leaves them behind. Ask the app endpoint when the
  // binding carries one, so a database whose schemas are gone is named a phantom instead of resolved as live.
  if (dataEndpoint) {
    const physical = await probeDatabaseDataPlane(dataEndpoint);
    if (physical.status === 'phantom') return { failure: phantomFailure(databaseId) };
  }
  return { id: appPublic.id };
}

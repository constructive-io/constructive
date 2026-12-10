import { NoAnswerError, passwordMeetsStepUp, stepUpWords } from '@agentic-kit/db-tools';
import { auth } from '@constructive-io/sdk';
import { ConfigStore } from 'appstash';

import { currentContextName, isContextName, loadSession } from './account-store';
import {
  agentEntryExists,
  AgentNameError,
  AgentRecord,
  AgentRecordUnreadable,
  type CachedToken,
  checkAgentName,
  createAgentEntry,
  deleteAgent,
  dropCachedToken,
  listAgentNames,
  readAgent,
  readCachedToken,
  writeAgent,
  writeCachedToken
} from './agent-store';
import { errorText, type KeyRevocation, revokeKey } from './api-key';
import { endSignIn, proofSignIn, type SignInProof } from './auth';
import {
  BackendStatusError,
  BackendUnreachableError,
  describeAuthError,
  errorCodes,
  errorContext,
  isNetworkError,
  isUnavailable,
  publicRefusal,
  RedirectRefusedError,
  trackedFetch,
  transportKind
} from './auth-error';
import { type BackendConfig, differingPlanes, type Endpoint, readBackend } from './backend-store';
import { type ConstructiveEnv, getConstructiveEnv } from './env';
import { afterStop, Operation, OperationStoppedError, type StepFailure, undoneText } from './operation';
import { agentBinding, renewFix, type ResolvedAgentSession, type Session, type SessionAccount } from './session';

/**
 * The org capability mask of an agent that may not change the schema: every
 * capability but `manage_database`. The platform's org capabilities are 64
 * bits wide, `manage_database` is org capability 12, and bit N counts from the
 * right. The backend right-pads a shorter mask with zeros, so the mask must be
 * the full width; a wider backend would read this one as removing more
 * capabilities, never fewer.
 */
const ORG_CAPABILITY_WIDTH = 64;
const MANAGE_DATABASE_BIT = 12;
export const SCHEMA_READ_ONLY_MASK = Array.from({ length: ORG_CAPABILITY_WIDTH }, (_, i) => (i === ORG_CAPABILITY_WIDTH - MANAGE_DATABASE_BIT ? '0' : '1')).join('');

/** The org membership type, where the platform's schema capabilities live. */
const ORG_MEMBERSHIP_TYPE = 2;

/** How long an agent's key lasts: the cap set on its principal, and what its key asks for. */
const AGENT_KEY_DAYS = 30;

/** Mint a new access token once less than this is left of the cached one: covers clock skew and one request. */
const TOKEN_MARGIN_MS = 30_000;

export type AgentErrorKind =
  | 'invalid-name'
  | 'not-a-person'
  | 'sign-in-required'
  | 'step-up-required'
  | 'name-taken'
  /** The backend holds the name for an agent outside this account, as agent names are unique across the backend. */
  | 'name-in-use'
  | 'not-found'
  /** The backend no longer has the agent's principal: it was deleted, from another computer or in the app. */
  | 'gone'
  /** The answer to a change was lost, so the backend may have made it: removing the agent clears what it made. */
  | 'answer-lost'
  | 'unreadable-record'
  /** Another backend than the person's session issued the agent's key, and only that backend can change it. */
  | 'issuer-mismatch'
  /** The backend holds something the operation would make again. */
  | 'conflict'
  | 'refused'
  | 'rate-limited'
  | 'backend-unreachable'
  | 'server-error';

/**
 * A failed agent operation. `code` is the server's error code when it gave one; `context` is the other context of this
 * store that records the agent, when that is why it failed. No secret is in it.
 */
export class AgentError extends Error {
  readonly context?: string;

  constructor(
    readonly kind: AgentErrorKind,
    message: string,
    readonly code?: string,
    options?: ErrorOptions & { context?: string }
  ) {
    super(message, options);
    this.name = 'AgentError';
    if (options?.context) this.context = options.context;
  }
}

const SIGN_IN_AGAIN = 'Sign in again with your password, then retry.';
const PASSWORD_ALONE_WILL_NOT_MEET = 'Signing in again with your password alone will not meet it.';

/** Classified by facts only: no answer, the HTTP status, then `extensions.code`. */
function agentFailure(err: unknown, what: string, endpoint: string, status: number | undefined): AgentError {
  if (isNetworkError(err)) return new AgentError('backend-unreachable', `${what} failed: ${describeAuthError(err)}`, undefined, { cause: err });
  if (err instanceof RedirectRefusedError) return new AgentError('server-error', `${what} failed: ${err.message}`, `HTTP_${err.status}`);
  if (err instanceof BackendStatusError) return new AgentError(transportKind(err), `${what} failed: ${describeAuthError(err)}.`, `HTTP_${err.status}`);
  if (status !== undefined && (status < 200 || status >= 300)) {
    return new AgentError('server-error', `${what} failed: the server at ${endpoint} answered HTTP ${status}. Retry later, or check the backend logs.`, `HTTP_${status}`);
  }
  const code = errorCodes(err)[0];
  if (!code) return new AgentError('server-error', `${what} failed: ${describeAuthError(err)}. Retry later, or check the backend logs.`);
  if (code.startsWith('STEP_UP_REQUIRED')) {
    const context = errorContext(err, code);
    const demand = stepUpWords(context);
    const next = passwordMeetsStepUp(context) ? SIGN_IN_AGAIN : PASSWORD_ALONE_WILL_NOT_MEET;
    return new AgentError('step-up-required', `${what} needs a recent sign-in (${demand || code}). ${next}`, code);
  }
  if (code === 'UNAUTHENTICATED' || code === 'NOT_AUTHENTICATED') return new AgentError('sign-in-required', `${what} was refused because the sign-in has ended (${code}). ${SIGN_IN_AGAIN}`, code);
  if (code.startsWith('PRINCIPAL_CANNOT_') || code === 'PRINCIPAL_REQUIRED') {
    return new AgentError('not-a-person', `${what} was refused: only the person, not an agent, may do this (${code}). Run it signed in as yourself.`, code);
  }
  if (code === 'PRINCIPAL_NOT_FOUND' || code === 'PRINCIPAL_NOT_OWNED') {
    return new AgentError('gone', `${what} failed: the backend no longer has this agent of yours (${code}); it was deleted, from another computer or in the app.`, code);
  }
  const refusal = publicRefusal(err);
  if (!refusal || isUnavailable(refusal)) return new AgentError('server-error', `${what} failed: ${describeAuthError(err)}. Retry later, or check the backend logs.`, code);
  const kind: AgentErrorKind = refusal.status === 404 ? 'not-found' : refusal.status === 409 ? 'conflict' : 'refused';
  return new AgentError(kind, `${what} was refused. ${refusal.words}`, refusal.code);
}

type AuthClient = ReturnType<typeof auth.createClient>;

/** One auth-plane call, its failure classified. */
async function call<T>(endpoint: Endpoint, bearer: string | undefined, what: string, request: (client: AuthClient) => { unwrap(): Promise<T> }): Promise<T> {
  const http = trackedFetch(endpoint);
  const client = auth.createClient({ endpoint, fetch: http.fetch, ...(bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {}) });
  try {
    return await request(client).unwrap();
  } catch (err) {
    throw agentFailure(err, what, endpoint, http.status());
  }
}

/** What a person must hold to manage agents: a stored session of their own, which names the account and the backend. */
interface SignedInPerson {
  kind: 'signed-in';
  source: 'store';
  context: string;
  backend: BackendConfig;
  account: SessionAccount;
}

function person(session: Session): SignedInPerson {
  if (session.kind !== 'signed-in' || session.source !== 'store') {
    const what =
      session.kind === 'signed-in' && session.source === 'agent'
        ? 'an agent, and only the person may manage agents'
        : session.kind === 'signed-in' || session.kind === 'signed-out'
          ? 'a credential from the environment, so there is no stored context to file the agent under'
          : 'no sign-in';
    throw new AgentError('not-a-person', `Managing agents needs the person signed in, with a session stored by this computer; this session is ${what}. Unset the CONSTRUCTIVE_* credential variables if they are set, sign in as yourself, then retry.`);
  }
  return session as SignedInPerson;
}

/** The person's stored bearer (the key, else the token another app stored), for the calls that make no credential. */
function storedBearer(owner: SignedInPerson): string {
  const { key, accessToken, accessTokenExpiresAt } = owner.account;
  const expires = key.kind === 'active' ? key.expiresAt : accessTokenExpiresAt;
  if (expires && Date.parse(expires) <= Date.now()) throw new AgentError('sign-in-required', `The person's sign-in ended at ${expires}. ${SIGN_IN_AGAIN}`);
  return key.kind === 'active' ? key.apiKey : accessToken;
}

/**
 * Run `task` with a new sign-in of the person (`proof`: the password, or the code of the challenge it started), which a
 * key for a principal needs, and end that sign-in on the server when it is done, also after `signal` stopped the run,
 * so no bearer session is left behind.
 * Throws a `SignInError` when the sign-in fails; `SecondFactorRequired` when the password needs a code.
 */
async function withFreshSignIn<T>(owner: SignedInPerson, proof: SignInProof, signal: AbortSignal | undefined, task: (bearer: string) => Promise<T>): Promise<T> {
  const endpoint = owner.backend.authEndpoint;
  if (!owner.account.email) throw new AgentError('sign-in-required', `The stored session records no email to sign in with. ${SIGN_IN_AGAIN}`);
  const fresh = await proofSignIn(endpoint, owner.account.email, proof);
  try {
    if (fresh.userId !== owner.account.userId) {
      throw new AgentError('not-a-person', `The password signed in another account than ${owner.account.email}, which is signed in here. Use the password of ${owner.account.email}.`);
    }
    return await task(fresh.accessToken);
  } finally {
    await afterStop(signal, () => endSignIn(endpoint, fresh.accessToken)).catch((): void => undefined);
  }
}

/**
 * An agent as listed, in one of five states: `ready`, `set-up-again` (its key has ended), `issuer-mismatch` (the
 * context now names other endpoints), `gone` (the backend no longer has it, which only `checkAgents` reads), or
 * `unreadable` (its record cannot be read; `problem` says why). An agent that is `ready` keeps working until its key
 * ends (`keyExpiresAt`) or it is removed, also after the person signs out.
 */
export type AgentInfo = AgentDetails | { name: string; context: string; state: 'unreadable'; problem: string };

export interface AgentDetails {
  name: string;
  context: string;
  principalId: string;
  /** The person who added the agent. */
  ownerId: string;
  schemaChanges: boolean;
  organization?: string;
  createdAt: string;
  keyExpiresAt: string;
  /** `set-up-again`: the key has ended. `issuer-mismatch`: the context now names other endpoints. `gone`: the backend no longer has it. */
  state: 'ready' | 'set-up-again' | 'issuer-mismatch' | 'gone';
}

function infoOf(store: ConfigStore, record: AgentRecord): AgentDetails {
  const stored = readBackend(store, record.context);
  let state: AgentDetails['state'] = 'ready';
  if (stored?.status !== 'complete' || differingPlanes(record.issuedFor, stored.backend).length > 0) state = 'issuer-mismatch';
  else if (Date.parse(record.keyExpiresAt) <= Date.now()) state = 'set-up-again';
  return {
    name: record.name,
    context: record.context,
    principalId: record.principalId,
    ownerId: record.ownerId,
    schemaChanges: record.schemaChanges,
    ...(record.organization ? { organization: record.organization } : {}),
    createdAt: record.createdAt,
    keyExpiresAt: record.keyExpiresAt,
    state
  };
}

/** The stored record of an agent the person manages, or the AgentError that says why there is none. */
function ownedRecord(store: ConfigStore, context: string, name: string): AgentRecord {
  let record: AgentRecord | null;
  try {
    record = readAgent(store, context, name);
  } catch (err) {
    if (err instanceof AgentRecordUnreadable) throw new AgentError('unreadable-record', `${err.message} Remove the agent and add it again.`);
    throw err;
  }
  if (!record) throw new AgentError('not-found', `There is no agent named "${name}" under the context "${context}".`);
  return record;
}

/** The record of an agent the person's backend issued: only that backend can change its principal or its key. */
function issuedRecord(store: ConfigStore, owner: SignedInPerson, name: string): AgentRecord {
  const record = ownedRecord(store, owner.context, name);
  if (differingPlanes(record.issuedFor, owner.backend).length > 0) {
    throw new AgentError(
      'issuer-mismatch',
      `The agent "${name}" was set up with the backend ${record.issuedFor.apiEndpoint}, not the one this context names now, so it was not changed. Remove the agent and add it again under this backend.`
    );
  }
  return record;
}

const nameTaken = (name: string, context: string) =>
  new AgentError('name-taken', `There is already an agent named "${name}" under the context "${context}". Pick another name, or remove that agent first.`);

/** The other context of this store than `except` that records an agent `matches` picks; undefined when none does. */
function recordedUnder(store: ConfigStore, except: string, matches: (record: AgentRecord) => boolean): string | undefined {
  for (const { name } of store.listContexts()) {
    const context = String(name);
    if (context === except || !isContextName(context)) continue;
    for (const agent of listAgentNames(store, context)) {
      try {
        const record = readAgent(store, context, agent);
        if (record && matches(record)) return context;
      } catch (err) {
        if (!(err instanceof AgentRecordUnreadable)) throw err;
      }
    }
  }
  return undefined;
}

/** An agent of the person on the backend that this context has no record of; `recordedUnder` names the other context of this store that has one. */
export interface UnrecordedAgent {
  name: string;
  principalId: string;
  recordedUnder?: string;
}

/**
 * The other context of this store that records an agent `name` of the person's backend, which holds the name there:
 * agent names are unique across the backend. Undefined when none does.
 */
export function contextRecording({ store, session, name }: { store: ConfigStore; session: Session; name: string }): string | undefined {
  const owner = person(session);
  return recordedUnder(store, owner.context, (record) => record.name === name && differingPlanes(record.issuedFor, owner.backend).length === 0);
}

function unrecordedOf(store: ConfigStore, context: string, principal: { principalId: string; name: string }): UnrecordedAgent {
  const recorded = recordedUnder(store, context, (record) => record.principalId === principal.principalId);
  return { name: principal.name, principalId: principal.principalId, ...(recorded ? { recordedUnder: recorded } : {}) };
}

function checkedName(name: string): string {
  try {
    return checkAgentName(name);
  } catch (err) {
    if (err instanceof AgentNameError) throw new AgentError('invalid-name', err.message);
    throw err;
  }
}

/** The signal that stops an agent operation, and what the person reads when it did, by the step it stopped in. */
interface AgentStop {
  signal?: AbortSignal;
  words: (step: string) => string;
}

/**
 * An agent operation (`Operation`): a failure before its commit throws the AgentError it was (or `map` makes of it),
 * with what was undone after its message; a stop throws an `OperationStoppedError` with `stop.words`.
 */
function agentOperation(map: (failure: StepFailure) => Error | undefined = () => undefined, stop?: AgentStop): Operation {
  return new Operation((failure) => {
    const tail = undoneText(failure.undone);
    const message = (text: string): string => (tail ? `${text} ${tail}` : text);
    if (failure.stopped && stop) return new OperationStoppedError(message(stop.words(failure.step)));
    const cause = map(failure) ?? failure.cause;
    if (cause instanceof AgentError) return new AgentError(cause.kind, message(cause.message), cause.code, cause.context ? { context: cause.context } : undefined);
    return new Error(message(errorText(cause)), { cause });
  }, stop?.signal);
}

async function createPrincipal(endpoint: Endpoint, bearer: string, name: string, organization: string | undefined): Promise<string> {
  const principalId = await call(endpoint, bearer, 'Creating the agent', (client) =>
    client.mutation.createPrincipal(
      { input: { name, useAdminOwner: false, ...(organization ? { entityIds: [organization] } : {}) } },
      { select: { result: true } }
    )
  ).then(
    (data) => (data as { createPrincipal?: { result?: string } })?.createPrincipal?.result,
    async (err: unknown) => {
      // The backend keeps one principal per name, across every account: this store has no record of the one it has.
      if (err instanceof AgentError && err.kind === 'conflict') throw await nameHeld(endpoint, bearer, name, err.code);
      const lost = err instanceof AgentError && err.cause instanceof BackendUnreachableError && err.cause.cause instanceof NoAnswerError && err.cause.cause.mayHaveArrived ? err.cause.cause : undefined;
      if (lost) {
        throw new AgentError(
          'answer-lost',
          `Creating the agent: the answer was lost (${lost.message}), so the backend may have made the agent "${name}" all the same, and nothing was stored here. ` +
            'Add it again: if the backend made it, the add says so.'
        );
      }
      throw err;
    }
  );
  if (!principalId) throw new AgentError('server-error', 'Creating the agent failed: the backend answered without a principal id. Retry later, or check the backend logs.');
  return principalId;
}

async function deletePrincipal(endpoint: Endpoint, bearer: string, principalId: string, what: string): Promise<unknown> {
  return call(endpoint, bearer, what, (client) => client.mutation.deletePrincipal({ input: { principalId } }, { select: { result: true } }));
}

type PrincipalFilter = { userId: { in: string[] } } | { name: { equalTo: string } };

/** The person's principals on the backend (those `where` picks), by the user id that names each, read with the person's bearer. */
async function ownPrincipals(endpoint: Endpoint, bearer: string, where?: PrincipalFilter): Promise<Array<{ principalId: string; name: string | null }>> {
  const data = await call(endpoint, bearer, 'Reading your agents on the backend', (client) => client.principal.findMany({ select: { userId: true, name: true }, ...(where ? { where } : {}) }));
  const nodes = (data as { principals?: { nodes?: Array<{ userId?: string | null; name?: string | null }> } })?.principals?.nodes ?? [];
  return nodes.flatMap((node) => (node.userId ? [{ principalId: node.userId, name: node.name ?? null }] : []));
}

/**
 * The refusal of a name the backend holds already: an agent of this person that no context of this store records, which
 * another computer or app may use, or an agent of another account, whose name this person cannot use.
 */
async function nameHeld(endpoint: Endpoint, bearer: string, name: string, code: string | undefined): Promise<AgentError> {
  const own = await ownPrincipals(endpoint, bearer, { name: { equalTo: name } }).then(
    (found): boolean | undefined => found.length > 0,
    (): undefined => undefined
  );
  if (own) {
    return new AgentError(
      'name-taken',
      `The backend has an agent of yours named "${name}", with no record under this context; another computer or app may use it. ` +
        'Add this one under another name; or, if nothing uses it, delete it, which deletes it on the backend, then add it again.',
      code
    );
  }
  if (own === false) {
    return new AgentError('name-in-use', `The name "${name}" is in use by an agent outside this account, and agent names are unique across the backend. Pick another name.`, code);
  }
  return new AgentError(
    'name-in-use',
    `The name "${name}" is in use on the backend, and whether by an agent of yours could not be read. Pick another name; or, if the agent is yours, remove it, which deletes it on the backend.`,
    code
  );
}

/** True only when the backend answered that the person has no principal `principalId`; false when it has, or could not be asked. */
async function principalGone(store: ConfigStore, record: AgentRecord, endpoint: Endpoint): Promise<boolean> {
  const owner = loadSession(store, record.context);
  if (!owner || owner.userId !== record.ownerId) return false;
  try {
    return (await ownPrincipals(endpoint, owner.apiKey ?? owner.accessToken, { userId: { in: [record.principalId] } })).length === 0;
  } catch {
    return false;
  }
}

async function revokeAgentKey(endpoint: Endpoint, bearer: string, keyId: string, what: string): Promise<void> {
  const data = await call(endpoint, bearer, what, (client) => client.mutation.revokeApiKey({ input: { keyId } }, { select: { result: true } }));
  if ((data as { revokeApiKey?: { result?: unknown } })?.revokeApiKey?.result !== true) {
    throw new AgentError('server-error', `${what} failed: the server did not confirm that the key was revoked.`);
  }
}

async function setScope(endpoint: Endpoint, bearer: string, principalId: string, schemaChanges: boolean): Promise<void> {
  const data = await call(endpoint, bearer, 'Setting what the agent may change', (client) =>
    client.mutation.setPrincipalScope(
      {
        input: {
          principalId,
          membershipType: ORG_MEMBERSHIP_TYPE,
          allowedMask: schemaChanges ? null : SCHEMA_READ_ONLY_MASK,
          // The scope's own default is true, which would give the agent the person's admin flag back.
          useAdminOwner: false,
          isActive: true,
          isReadOnly: false
        }
      },
      { select: { result: true } }
    )
  );
  if ((data as { setPrincipalScope?: { result?: unknown } })?.setPrincipalScope?.result !== true) {
    throw new AgentError('server-error', 'Setting what the agent may change failed: the server did not confirm the change.');
  }
}

/** Cap every key minted for the principal; the backend applies a cap when it mints a key, so this comes first. */
async function capKeys(endpoint: Endpoint, bearer: string, principalId: string): Promise<void> {
  // The generated SDK types this input as a table patch; the backend's updatePrincipal takes each setting as its own argument.
  const input = { principalId, apiKeyMaxDuration: { days: AGENT_KEY_DAYS } } as unknown as Parameters<AuthClient['mutation']['updatePrincipal']>[0]['input'];
  const capped = await call(endpoint, bearer, "Capping the agent's key lifetime", (client) => client.mutation.updatePrincipal({ input }, { select: { result: true } })).then(
    (data) => (data as { updatePrincipal?: { result?: boolean } })?.updatePrincipal?.result
  );
  if (capped !== true) throw new AgentError('server-error', "Capping the agent's key lifetime failed: the backend did not confirm it. Retry later, or check the backend logs.");
}

async function createKey(endpoint: Endpoint, bearer: string, principalId: string, name: string): Promise<{ apiKey: string; keyId: string; keyExpiresAt: string }> {
  const data = await call(endpoint, bearer, 'Creating the key of the agent', (client) =>
    client.mutation.createApiKey(
      { input: { keyName: `agent:${name}`, accessLevel: 'full_access', mfaLevel: 'none', expiresIn: { days: AGENT_KEY_DAYS }, principalId } },
      { select: { result: { select: { apiKey: true, keyId: true, expiresAt: true } } } }
    )
  );
  const key = (data as { createApiKey?: { result?: { apiKey?: string; keyId?: string; expiresAt?: string } } })?.createApiKey?.result;
  const expiresAt = key?.expiresAt ? Date.parse(key.expiresAt) : NaN;
  if (!key?.apiKey || !key.keyId || !key.expiresAt || !(expiresAt > Date.now())) {
    const keyId = key?.keyId;
    const revoked = keyId ? await revokeKey(keyId, (id) => revokeAgentKey(endpoint, bearer, id, 'Revoking a key that cannot be stored')) : undefined;
    const cleanup = revoked?.kind === 'revoked' ? ' That key was revoked.' : keyId ? ` Revoke the key ${keyId} in the app.` : '';
    throw new AgentError('server-error', `Creating the key of the agent failed: the backend did not return a complete key with an end in the future.${cleanup} Retry later, or check the backend logs.`);
  }
  return { apiKey: key.apiKey, keyId: key.keyId, keyExpiresAt: key.expiresAt };
}

/**
 * Create an agent of the signed-in person: a principal that does not share the
 * person's admin flag, held to `organization` when one is given, that may not
 * change the schema unless `allowSchemaChanges`, with every key of it capped at
 * 30 days, and one such key, stored under the person's context. This package
 * uses the key only to mint access tokens, but the backend accepts the key itself
 * on requests too. It signs the person in afresh with the password (or the
 * code of the challenge the password started) and ends that sign-in when done.
 * A failure after the principal exists deletes it again and says so.
 */
export async function createAgent({
  store,
  session,
  name,
  organization,
  allowSchemaChanges,
  signal,
  ...proof
}: {
  store: ConfigStore;
  session: Session;
  name: string;
  organization?: string;
  allowSchemaChanges: boolean;
  /** Once it aborts, nothing more is sent or stored, the principal made is deleted again, and an `OperationStoppedError` says so. */
  signal?: AbortSignal;
} & SignInProof): Promise<AgentInfo> {
  const agentName = checkedName(name);
  const owner = person(session);
  const context = owner.context;
  if (agentEntryExists(store, context, agentName)) throw nameTaken(agentName, context);
  const elsewhere = contextRecording({ store, session, name: agentName });
  if (elsewhere) {
    throw new AgentError(
      'name-taken',
      `The agent "${agentName}" is recorded under the context "${elsewhere}" of this computer, and agent names are unique across the backend. Add this one under another name, or use that agent from its context.`,
      undefined,
      { context: elsewhere }
    );
  }
  return withFreshSignIn(owner, proof as SignInProof, signal, (bearer) => createWith(store, owner, bearer, agentName, organization, allowSchemaChanges, signal));
}

/**
 *   create the principal [undo: delete it] -> set its scope -> cap its keys -> create its key -> COMMIT: store the agent
 *
 * The steps after the first need no undo of their own: deleting the principal ends its scope and its key.
 */
async function createWith(
  store: ConfigStore,
  owner: SignedInPerson,
  bearer: string,
  agentName: string,
  organization: string | undefined,
  allowSchemaChanges: boolean,
  signal: AbortSignal | undefined
): Promise<AgentInfo> {
  const context = owner.context;
  const endpoint = owner.backend.authEndpoint;
  const stop: AgentStop = {
    signal,
    words: (step) =>
      step === 'create the principal'
        ? `The agent add was stopped while the backend made the agent "${agentName}", so it may have made it all the same, and nothing was stored here. Add it again: if the backend made it, the add says so.`
        : `The agent add was stopped before "${agentName}" was stored, so nothing was stored here.`
  };
  // Another add of this name may have finished since the first check.
  const op = agentOperation(({ cause }) => ((cause as NodeJS.ErrnoException)?.code === 'EEXIST' ? nameTaken(agentName, context) : undefined), stop);
  const principalId = await op.step('create the principal', () => createPrincipal(endpoint, bearer, agentName, organization), {
    run: (id) => deletePrincipal(endpoint, bearer, id, 'Deleting the half-made agent'),
    undone: 'The principal it made was deleted again.',
    notUndone: (id, reason) => `The principal ${id} it made could not be deleted (${reason}); delete it from the app.`
  });
  await op.step('set its scope', () => setScope(endpoint, bearer, principalId, allowSchemaChanges));
  await op.step('cap its keys', () => capKeys(endpoint, bearer, principalId));
  const key = await op.step('create its key', () => createKey(endpoint, bearer, principalId, agentName));
  const record: AgentRecord = {
    name: agentName,
    context,
    principalId,
    ownerId: owner.account.userId,
    ...(organization ? { organization } : {}),
    schemaChanges: allowSchemaChanges,
    createdAt: new Date().toISOString(),
    issuedFor: owner.backend,
    ...key
  };
  return op.commit('store the agent', () => {
    const info = infoOf(store, record);
    createAgentEntry(store, record);
    return info;
  });
}

/**
 * `agents` with the state the backend gives them: `gone` for an agent of this backend and of the signed-in person whose
 * principal it no longer has (the backend shows a person only their own), and `unrecorded`, the person's agents on the
 * backend that this context has no record of. One read with the person's stored bearer; when it fails, the states stay
 * as they were and `unchecked` says why.
 */
export async function checkAgents({
  store,
  session,
  agents
}: {
  store: ConfigStore;
  session: Session;
  agents: AgentInfo[];
}): Promise<{ agents: AgentInfo[]; unrecorded: UnrecordedAgent[]; unchecked?: string }> {
  let owner: SignedInPerson;
  let found: Array<{ principalId: string; name: string | null }>;
  try {
    owner = person(session);
    found = await ownPrincipals(owner.backend.authEndpoint, storedBearer(owner));
  } catch (err) {
    return { agents, unrecorded: [], unchecked: errorText(err) };
  }
  const held = new Set(found.map(({ principalId }) => principalId));
  const checked = agents.map((info): AgentInfo =>
    (info.state === 'ready' || info.state === 'set-up-again') && info.ownerId === owner.account.userId && !held.has(info.principalId) ? { ...info, state: 'gone' } : info
  );
  const listed = new Set(agents.flatMap((info) => (info.state === 'unreadable' ? [info.name] : [info.name, info.principalId])));
  const unrecorded = found
    .filter((principal): principal is { principalId: string; name: string } => principal.name !== null && !listed.has(principal.principalId) && !listed.has(principal.name))
    .map((principal) => unrecordedOf(store, owner.context, principal))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { agents: checked, unrecorded };
}

/**
 * The agent `name` of the person on the backend that this context has no record of, as an add whose answer was lost
 * leaves it, or another computer or app made; null when this context records it or the backend has no such agent.
 */
export async function unrecordedAgent({ store, session, name }: { store: ConfigStore; session: Session; name: string }): Promise<UnrecordedAgent | null> {
  const owner = person(session);
  if (agentEntryExists(store, owner.context, checkedName(name))) return null;
  const [found] = await ownPrincipals(owner.backend.authEndpoint, storedBearer(owner), { name: { equalTo: name } });
  return found ? unrecordedOf(store, owner.context, { principalId: found.principalId, name }) : null;
}

export function listAgents({ store, context }: { store: ConfigStore; context?: string }): AgentInfo[] {
  const resolved = context ?? currentContextName(store);
  if (!resolved) return [];
  return listAgentNames(store, resolved).flatMap((name): AgentInfo[] => {
    try {
      const record = readAgent(store, resolved, name);
      return record ? [infoOf(store, record)] : [];
    } catch (err) {
      if (!(err instanceof AgentRecordUnreadable)) throw err;
      return [{ name, context: resolved, state: 'unreadable', problem: `${err.message} Remove the agent and add it again.` }];
    }
  });
}

type Unusable = Extract<ResolvedAgentSession, { kind: 'agent-unusable' }>;

/**
 * Mint an access token with the agent's key, for its principal, at the checked auth endpoint of the context the key
 * was bound to. The refresh token the backend makes is never asked for.
 */
async function mint(record: AgentRecord, authEndpoint: Endpoint): Promise<CachedToken | Unusable> {
  const unusable = (reason: Unusable['reason'], problem: string, fix: string): Unusable => ({ kind: 'agent-unusable', context: record.context, agent: record.name, reason, problem, fix });
  let result: { accessToken?: string; accessExpiresAt?: string } | undefined;
  try {
    const data = await call(authEndpoint, record.apiKey, 'Issuing the agent an access token', (client) =>
      client.mutation.mintAccessToken(
        { input: { principalId: record.principalId, intent: `agent:${record.name}` } },
        { select: { result: { select: { accessToken: true, accessExpiresAt: true } } } }
      )
    );
    result = (data as { mintAccessToken?: { result?: typeof result } })?.mintAccessToken?.result;
  } catch (err) {
    if (!(err instanceof AgentError)) throw err;
    if (err.kind === 'sign-in-required' || err.kind === 'gone') {
      return unusable('set-up-again', `The backend no longer accepts the key of the agent "${record.name}" (${err.code}): the agent was removed, or its key was revoked or has ended.`, renewFix(record.name));
    }
    return unusable('mint-failed', err.message, 'Retry: the key of the agent is unchanged.');
  }
  if (!result?.accessToken || !result.accessExpiresAt) {
    return unusable('mint-failed', `Issuing the agent "${record.name}" an access token failed: the backend answered without a token.`, 'Retry later, or check the backend logs.');
  }
  const ends = Date.parse(result.accessExpiresAt);
  if (Number.isNaN(ends) || ends <= Date.now()) {
    return unusable('mint-failed', `Issuing the agent "${record.name}" an access token failed: the backend gave it an end that is not a time in the future, so it was not used.`, 'Retry later, or check the backend logs.');
  }
  return { keyId: record.keyId, accessToken: result.accessToken, accessExpiresAt: result.accessExpiresAt };
}

/**
 * The agent's session for use: the cached access token while more than a
 * short margin of it is left, else a new one minted with the agent's key and
 * cached. Processes need no lock: a token may be used many times, so two that
 * mint at once both work, and the cache keeps one of them.
 *
 * `rejectedToken` is an access token of this agent that the backend just
 * refused as signed out. When it is the cached one, that entry is dropped and
 * one token is minted from the key; when another process already cached a new
 * one, that one is used. It never retries on its own, so a caller passes it
 * once per refusal.
 */
export async function agentSession({
  store,
  name,
  context,
  env = getConstructiveEnv(),
  rejectedToken
}: {
  store: ConfigStore;
  name: string;
  context?: string;
  env?: ConstructiveEnv;
  rejectedToken?: string;
}): Promise<ResolvedAgentSession> {
  const bound = agentBinding({ store, context, env, agent: name });
  if (bound.kind !== 'bound') return bound;
  const { record } = bound;
  let cached = readCachedToken(store, bound.context, record.name);
  if (rejectedToken !== undefined && cached?.accessToken === rejectedToken) {
    dropCachedToken(store, bound.context, record.name);
    cached = null;
  }
  let token: CachedToken;
  if (cached && cached.keyId === record.keyId && Date.parse(cached.accessExpiresAt) - Date.now() > TOKEN_MARGIN_MS) {
    token = cached;
  } else {
    const minted = await mint(record, bound.backend.authEndpoint);
    if ('kind' in minted) {
      if (minted.reason !== 'set-up-again' || !(await principalGone(store, record, bound.backend.authEndpoint))) return minted;
      return {
        ...minted,
        reason: 'gone',
        problem: `The agent "${record.name}" is gone from the backend: it was deleted, from another computer or in the app, so its key works no more.`,
        fix: 'Remove the agent here, then add it again if you still need it.'
      };
    }
    writeCachedToken(store, bound.context, record.name, minted);
    token = minted;
  }
  const person = loadSession(store, bound.context);
  const email = person?.userId === record.ownerId && person.email ? person.email : undefined;
  return {
    kind: 'signed-in',
    source: 'agent',
    context: bound.context,
    backend: bound.backend,
    account: { userId: record.ownerId, ...(email ? { email } : {}), accessToken: token.accessToken, accessTokenExpiresAt: token.accessExpiresAt, key: { kind: 'none' } },
    agent: { name: record.name, principalId: record.principalId, schemaChanges: record.schemaChanges, accessExpiresAt: token.accessExpiresAt, keyExpiresAt: record.keyExpiresAt }
  };
}

/**
 * Change what an agent may do with the schema, on the backend and in its record:
 *
 *   change the scope [undo: change it back] -> COMMIT: store the record
 */
async function setSchemaChanges(store: ConfigStore, session: Session, name: string, schemaChanges: boolean): Promise<AgentInfo> {
  const agentName = checkedName(name);
  const owner = person(session);
  const record = issuedRecord(store, owner, agentName);
  const endpoint = owner.backend.authEndpoint;
  const bearer = storedBearer(owner);
  const op = agentOperation();
  await op.step('change the scope', () => setScope(endpoint, bearer, record.principalId, schemaChanges), {
    run: () => setScope(endpoint, bearer, record.principalId, record.schemaChanges),
    undone: 'The scope was set back on the backend, so nothing changed.',
    notUndone: (_value, reason) =>
      `The backend kept the change, and setting it back failed too (${reason}), so the stored record does not show it. Run the same change again to store it.`
  });
  return op.commit('store the record', () => {
    const current = issuedRecord(store, owner, agentName);
    if (current.principalId !== record.principalId) throw new AgentError('conflict', 'The stored agent changed. Retry the scope change.');
    const updated = { ...current, schemaChanges };
    const info = infoOf(store, updated);
    writeAgent(store, updated);
    return info;
  });
}

/** Let an agent change the schema: the scope's mask is removed. */
export const grantSchemaChanges = ({ store, session, name }: { store: ConfigStore; session: Session; name: string }) => setSchemaChanges(store, session, name, true);

/** Stop an agent changing the schema: `manage_database` is masked out again. */
export const revokeSchemaChanges = ({ store, session, name }: { store: ConfigStore; session: Session; name: string }) => setSchemaChanges(store, session, name, false);

/** A renewed agent, and what happened to its old key. */
export interface AgentRenewal {
  agent: AgentInfo;
  previousKey: KeyRevocation;
}

/**
 * Give an agent a new 30-day key for the same principal, so it keeps its
 * grants: with a new password sign-in of the person (ended when done), the new
 * key is stored first, the cached token dropped, then the old key revoked,
 * which ends every token minted with it. A failure before the new key is
 * stored keeps the old key and the record as they were.
 */
export async function renewAgentKey({
  store,
  session,
  name,
  signal,
  ...proof
}: {
  store: ConfigStore;
  session: Session;
  name: string;
  /** Once it aborts, nothing more is sent or stored, the new key is revoked again, and an `OperationStoppedError` says so. */
  signal?: AbortSignal;
} & SignInProof): Promise<AgentRenewal> {
  const agentName = checkedName(name);
  const owner = person(session);
  const record = issuedRecord(store, owner, agentName);
  const endpoint = owner.backend.authEndpoint;
  return withFreshSignIn(owner, proof as SignInProof, signal, async (bearer) => {
    //   create the new key [undo: revoke it] -> COMMIT: store it -> drop the cached token -> revoke the old key
    const op = agentOperation(undefined, { signal, words: () => 'The renewal was stopped before the new key was stored.' });
    const key = await op.step('create the new key', () => createKey(endpoint, bearer, record.principalId, agentName), {
      run: (made) => revokeAgentKey(endpoint, bearer, made.keyId, 'Revoking the new key that could not be stored'),
      undone: 'The new key was revoked again; the old key still works.',
      notUndone: (made, reason) => `The new key ${made.keyId} could not be revoked (${reason}); revoke it in the app. The old key still works.`
    });
    const renewed: AgentRecord = { ...record, ...key };
    const agent = await op.commit('store the new key', () => {
      const current = issuedRecord(store, owner, agentName);
      if (current.principalId !== record.principalId || current.keyId !== record.keyId) {
        throw new AgentError('conflict', 'The stored agent or its key changed. Retry the renewal.');
      }
      const updated = { ...renewed, schemaChanges: current.schemaChanges };
      const info = infoOf(store, updated);
      writeAgent(store, updated);
      return info;
    });
    dropCachedToken(store, owner.context, agentName);
    const previousKey = await revokeKey(record.keyId, (keyId) => revokeAgentKey(endpoint, bearer, keyId, 'Revoking the old key of the agent'));
    return { agent, previousKey };
  });
}

/**
 * Delete the agent's principal on the backend, which ends its key and every
 * token minted with it at once, then its stored entry and cached token. A
 * failed delete keeps the entry and throws; a principal the backend no longer
 * has is `already-gone`, and its entry is removed. An agent that another
 * backend issued is `entry-removed`, with nothing sent: its problem names where
 * its key still works.
 */
export type AgentRemoval =
  | { kind: 'removed' | 'already-gone'; name: string }
  /** The record could not be read, or another backend issued it: only the entry was removed, and `problem` says what is left. */
  | { kind: 'entry-removed'; name: string; problem: string }
  /** The principal was deleted, so its key and tokens are ended, but its entry could not be removed: `problem` says how to finish. */
  | { kind: 'entry-left'; name: string; problem: string };

export async function removeAgent({ store, session, name }: { store: ConfigStore; session: Session; name: string }): Promise<AgentRemoval> {
  const agentName = checkedName(name);
  const owner = person(session);
  let record: AgentRecord;
  try {
    record = ownedRecord(store, owner.context, agentName);
  } catch (err) {
    if (err instanceof AgentError && err.kind === 'not-found') return removeUnrecorded(store, owner, agentName);
    if (!(err instanceof AgentError && err.kind === 'unreadable-record')) throw err;
    deleteAgent(store, owner.context, agentName);
    return {
      kind: 'entry-removed',
      name: agentName,
      problem: `The stored record of the agent "${agentName}" could not be read, so its principal is unknown and was not deleted. Delete the principal "${agentName}" in the app; its credential works until then.`
    };
  }
  // Only the backend that issued the key can delete its principal, and this session belongs to another one: asking it
  // would only hear that the principal is not there.
  if (differingPlanes(record.issuedFor, owner.backend).length > 0) {
    deleteAgent(store, owner.context, agentName);
    return {
      kind: 'entry-removed',
      name: agentName,
      problem: `The agent "${agentName}" was set up with the backend ${record.issuedFor.apiEndpoint}, not the one this context names now, so only its entry here was removed. Its key works on that backend until ${record.keyExpiresAt}: delete the principal "${agentName}" in the app of that backend to end it now.`
    };
  }
  //   COMMIT: delete the principal (no undo: it ends the key and every token) -> remove the entry
  const op = agentOperation();
  const kind = await op.commit('delete the principal', async (): Promise<'removed' | 'already-gone'> => {
    try {
      const data = await deletePrincipal(owner.backend.authEndpoint, storedBearer(owner), record.principalId, 'Removing the agent');
      const payload = (data as { deletePrincipal?: { result?: unknown } | null })?.deletePrincipal;
      if (!payload) return 'already-gone';
      if (payload.result !== true) throw new AgentError('server-error', 'Removing the agent failed: the server did not confirm that its principal was deleted.');
      return 'removed';
    } catch (err) {
      if (err instanceof AgentError && err.kind === 'gone') return 'already-gone';
      if (err instanceof AgentError) throw new AgentError(err.kind, `${err.message} The agent is still stored, and its credential still works.`, err.code);
      throw err;
    }
  });
  return op.settle(
    'remove the entry',
    (): AgentRemoval => {
      deleteAgent(store, owner.context, agentName);
      return { kind, name: agentName };
    },
    (cause): AgentRemoval => ({
      kind: 'entry-left',
      name: agentName,
      problem: `The principal of the agent "${agentName}" was deleted, which ended its key and its tokens, but its entry here could not be removed (${errorText(cause)}). Remove the agent again to remove the entry.`
    })
  );
}

/**
 * Remove an agent this context has no record of, as an add whose answer was lost leaves it: its principal is found on
 * the backend by name and deleted. Not found when the backend has no agent of that name either, or when another context
 * of this store records it, which still uses it.
 */
async function removeUnrecorded(store: ConfigStore, owner: SignedInPerson, name: string): Promise<AgentRemoval> {
  const endpoint = owner.backend.authEndpoint;
  const bearer = storedBearer(owner);
  const [found] = await ownPrincipals(endpoint, bearer, { name: { equalTo: name } });
  if (!found) throw new AgentError('not-found', `There is no agent named "${name}" under the context "${owner.context}", on this computer or on the backend.`);
  const { recordedUnder: context } = unrecordedOf(store, owner.context, { principalId: found.principalId, name });
  if (context) {
    throw new AgentError(
      'not-found',
      `There is no agent named "${name}" under the context "${owner.context}": the context "${context}" of this computer records it and uses it, so it was not deleted. Delete it from that context.`,
      undefined,
      { context }
    );
  }
  const data = await deletePrincipal(endpoint, bearer, found.principalId, 'Removing the agent');
  if ((data as { deletePrincipal?: { result?: unknown } | null })?.deletePrincipal?.result !== true) {
    throw new AgentError('server-error', 'Removing the agent failed: the server did not confirm that its principal was deleted.');
  }
  return { kind: 'removed', name };
}

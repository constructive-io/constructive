import { deriveSubdomainEndpoint } from '@agentic-kit/db-tools';
import type { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as path from 'path';

import { checkContextName, storeDirs } from './account-store';
import { writeAtomic } from './agent-store';
import { endSignIn, proofSignIn, type SignInProof } from './auth';
import { type BackendConfig, checkedEndpoint, type Endpoint, EndpointError } from './backend-store';

/**
 * A sign-in to an app's own auth plane, as one of the app's users: the record tools act as that user, under the app's
 * own row rules, never as the person's account. One per database of a context, in the store's cache with mode 0600,
 * since its token is short-lived and a new sign-in replaces it.
 */
export type AppSession = {
  databaseId: string;
  databaseName: string;
  userId: string;
  email: string;
  accessToken: string;
  accessTokenExpiresAt?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkDatabaseId(id: string): string {
  if (!UUID.test(id)) throw new Error('A database id is a UUID, so this one names no app sign-in of the store.');
  return id;
}

const appFile = (store: ConfigStore, context: string, databaseId: string): string =>
  path.join(storeDirs(store).cache, 'apps', checkContextName(context), `${checkDatabaseId(databaseId)}.json`);

const appDeviceFile = (store: ConfigStore, context: string, databaseId: string): string =>
  path.join(storeDirs(store).cache, 'apps', checkContextName(context), `${checkDatabaseId(databaseId)}.device.json`);

/** The planes the backend serves for each database, each on a host of its own. */
export type AppEndpointPlane = 'api' | 'auth' | 'admin' | 'usage' | 'storage';

/**
 * The `plane` endpoint of the database `databaseName` on `backend`: the backend's own host with its first label made
 * `<plane>-<name>` (api-shop, auth-shop), as the backend serves each database's planes. The auth plane comes from the
 * backend's auth host, with its query string, every other plane from its api host. The app sign-in goes to it, so it
 * passes the same check as a context's endpoint, and throws `EndpointError` when it fails it: on a backend on bare
 * localhost, auth-shop is no longer a host of this machine.
 */
export function appEndpoint(backend: BackendConfig, databaseName: string, plane: AppEndpointPlane): Endpoint {
  const base = plane === 'auth' ? backend.authEndpoint : backend.apiEndpoint;
  const endpoint = new URL(deriveSubdomainEndpoint(base, `${plane}-${databaseName}`));
  if (endpoint.hostname === new URL(base).hostname) {
    throw new EndpointError('not-derivable', plane === 'auth' ? 'auth' : 'api', `The backend's host ${endpoint.hostname} is an IP address, which has no first label to make ${plane}-${databaseName}.`);
  }
  if (plane === 'auth') endpoint.search = new URL(base).search;
  return checkedEndpoint(plane === 'auth' ? 'auth' : 'api', endpoint.toString());
}

/** The auth plane of the database `databaseName` on `backend`, where app login signs in. */
export const appAuthEndpoint = (backend: BackendConfig, databaseName: string): Endpoint => appEndpoint(backend, databaseName, 'auth');

/** The app sign-in of `databaseId` stored under `context`, or null when there is none that can be read. */
export function loadAppSession(store: ConfigStore, context: string, databaseId: string): AppSession | null {
  let value: Partial<AppSession>;
  try {
    value = JSON.parse(fs.readFileSync(appFile(store, context, databaseId), 'utf8'));
  } catch {
    return null;
  }
  return value?.databaseId === databaseId && typeof value.accessToken === 'string' && typeof value.userId === 'string' ? (value as AppSession) : null;
}

/** Stores an app sign-in for `session.databaseId` under `context` (mode 0600, atomic replace). */
export function saveAppSession(store: ConfigStore, context: string, session: AppSession): AppSession {
  const file = appFile(store, context, session.databaseId);
  writeAtomic(file, JSON.stringify(session), 'replace');
  return session;
}

/** The device token remembered for tenant owner handoff device-approval retries on `databaseId`, or null. */
export function loadAppDeviceToken(store: ConfigStore, context: string, databaseId: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(appDeviceFile(store, context, databaseId), 'utf8')) as {
      databaseId?: unknown;
      deviceToken?: unknown;
    };
    return parsed?.databaseId === databaseId && typeof parsed.deviceToken === 'string' && parsed.deviceToken.length > 0
      ? parsed.deviceToken
      : null;
  } catch {
    return null;
  }
}

/** Persists a pending/approved tenant device token for `databaseId` under `context` (mode 0600, atomic replace). */
export function saveAppDeviceToken(store: ConfigStore, context: string, databaseId: string, deviceToken: string): void {
  const file = appDeviceFile(store, context, databaseId);
  writeAtomic(file, JSON.stringify({ databaseId, deviceToken }), 'replace');
}

/** Removes any stored tenant device token for `databaseId` under `context`. */
export function clearAppDeviceToken(store: ConfigStore, context: string, databaseId: string): void {
  fs.rmSync(appDeviceFile(store, context, databaseId), { force: true });
}

/**
 * Sign in to the app of `database` as one of its users, with the app's own email and password (or the code of the
 * challenge the password started), and store the sign-in under `context`, replacing the one there. A failed sign-in
 * stores nothing and throws a `SignInError`; `SecondFactorRequired` when the password needs a code.
 */
export async function appSignIn({
  store,
  context,
  backend,
  database,
  email,
  ...proof
}: {
  store: ConfigStore;
  context: string;
  backend: BackendConfig;
  database: { id: string; name: string };
  email: string;
} & SignInProof): Promise<AppSession> {
  const signedIn = await proofSignIn(appAuthEndpoint(backend, database.name), email, proof as SignInProof);
  return saveAppSession(store, context, {
    databaseId: database.id,
    databaseName: database.name,
    userId: signedIn.userId,
    email: signedIn.email,
    accessToken: signedIn.accessToken,
    ...(signedIn.accessTokenExpiresAt ? { accessTokenExpiresAt: signedIn.accessTokenExpiresAt } : {})
  });
}

/**
 * End the app sign-in of `databaseId` stored under `context` and remove it. The app's server ends its session when it
 * answers; the stored sign-in goes either way. False when there was none.
 */
export async function appSignOut({ store, context, backend, databaseId }: { store: ConfigStore; context: string; backend: BackendConfig; databaseId: string }): Promise<boolean> {
  const session = loadAppSession(store, context, databaseId);
  if (!session) return false;
  await endSignIn(appAuthEndpoint(backend, session.databaseName), session.accessToken).catch((): void => undefined);
  fs.rmSync(appFile(store, context, databaseId), { force: true });
  clearAppDeviceToken(store, context, databaseId);
  return true;
}

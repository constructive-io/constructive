import type { ProjectApi } from '@agentic-kit/db-tools';
import type { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as path from 'path';

import { checkContextName, storeDirs } from './account-store';
import { writeAtomic } from './agent-store';
import { endSignIn, proofSignIn, type SignInProof } from './auth';
import { checkedEndpoint, type Endpoint, EndpointError } from './backend-store';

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

export type AppEndpointPlane = 'app' | 'auth' | 'admin' | 'usage' | 'storage';

export function appEndpoint(app: Pick<ProjectApi, 'name' | 'endpoints'>, plane: AppEndpointPlane): Endpoint {
  const endpoint = app.endpoints.find(({ name }) => name === plane)?.url;
  if (!endpoint) throw new EndpointError('missing-endpoint', plane === 'auth' ? 'auth' : 'api', `The database ${app.name} has no published ${plane} endpoint.`);
  return checkedEndpoint(plane === 'auth' ? 'auth' : 'api', endpoint);
}

/** The published auth URL where app login signs in. */
export const appAuthEndpoint = (app: Pick<ProjectApi, 'name' | 'endpoints'>): Endpoint => appEndpoint(app, 'auth');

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
  authEndpoint,
  database,
  email,
  ...proof
}: {
  store: ConfigStore;
  context: string;
  authEndpoint: string;
  database: { id: string; name: string };
  email: string;
} & SignInProof): Promise<AppSession> {
  const signedIn = await proofSignIn(checkedEndpoint('auth', authEndpoint), email, proof as SignInProof);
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
export async function appSignOut({ store, context, authEndpoint, databaseId }: { store: ConfigStore; context: string; authEndpoint: string; databaseId: string }): Promise<boolean> {
  const session = loadAppSession(store, context, databaseId);
  if (!session) return false;
  await endSignIn(checkedEndpoint('auth', authEndpoint), session.accessToken).catch((): void => undefined);
  fs.rmSync(appFile(store, context, databaseId), { force: true });
  clearAppDeviceToken(store, context, databaseId);
  return true;
}

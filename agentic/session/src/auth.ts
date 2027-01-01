import { NoAnswerError } from '@agentic-kit/db-tools';
import { auth } from '@constructive-io/sdk';
import { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as path from 'path';

import { AccountSession, checkContextName, clearSession, loadSession, saveSession, storeDirs } from './account-store';
import { writeAtomic } from './agent-store';
import { API_KEY_DAYS, API_KEY_NAME, buildCreateApiKeyInput, errorText, KeyRevocation, MintedApiKey, parseMintedKey, revokeKey } from './api-key';
import { BackendStatusError, BackendUnreachableError, describeAuthError, errorCodes, isNetworkError, RedirectRefusedError, SignInError, signInFailure, trackedFetch, transportKind } from './auth-error';
import {
  BackendConfig,
  backendConflict,
  checkedEndpoint,
  contextNameFor,
  Endpoint,
  EndpointError,
  restoreBackend,
  selectBackend,
  writeBackend
} from './backend-store';
import { type ConstructiveEnv } from './env';
import { Operation, OperationStoppedError, type StepFailure, undoneText } from './operation';
import { type PersonSession, resolveSession, type Session, sessionProblem } from './session';

type AuthClient = ReturnType<typeof auth.createClient>;

interface AuthRecord {
  userId?: string | null;
  accessToken?: string | null;
  accessTokenExpiresAt?: string | null;
  mfaRequired?: boolean | null;
  mfaChallengeToken?: string | null;
  totpEnabled?: boolean | null;
}

const SELECT = {
  result: {
    select: { userId: true, accessToken: true, accessTokenExpiresAt: true, mfaRequired: true, mfaChallengeToken: true, totpEnabled: true }
  }
} as const;

const CREATE_KEY_SELECT = {
  result: { select: { apiKey: true, keyId: true, expiresAt: true } }
} as const;

const REVOKE_KEY_SELECT = { result: true } as const;

const NO_ISSUER = 'The session did not record the auth endpoint that issued it, so its key was not sent anywhere to be revoked; it stays valid until it expires.';

/** Talks to one auth endpoint with one bearer. */
function keyClient(endpoint: Endpoint, bearer: string) {
  const client: AuthClient = auth.createClient({ endpoint, headers: { Authorization: `Bearer ${bearer}` }, fetch: trackedFetch(endpoint).fetch });
  type MintResponse = { createApiKey?: { result?: { apiKey?: string; keyId?: string; expiresAt?: string } } } | undefined;
  return {
    async mint(): Promise<MintedApiKey> {
      const data = (await client.mutation
        .createApiKey({ input: buildCreateApiKeyInput({ days: API_KEY_DAYS }) }, { select: CREATE_KEY_SELECT })
        .unwrap()) as MintResponse;
      return parseMintedKey(data?.createApiKey?.result);
    },
    async revoke(keyId: string): Promise<void> {
      let data: { revokeApiKey?: { result?: unknown } } | undefined;
      try {
        data = (await client.mutation.revokeApiKey({ input: { keyId } }, { select: REVOKE_KEY_SELECT }).unwrap()) as typeof data;
      } catch (err) {
        throw new Error(describeAuthError(err), { cause: err });
      }
      if (data?.revokeApiKey?.result !== true) throw new Error('the server did not confirm that the key was revoked');
    }
  };
}

/**
 * Where a stored session's key is revoked: the auth endpoint that issued it, as recorded (`issuedFor`, else Desktop's
 * `authEndpoint`), checked like any endpoint before a bearer goes there. A session that records only that endpoint
 * still names its issuer, so its own token may go back there, though it is never used for anything else.
 */
function issuerOf(session: AccountSession): { kind: 'known'; endpoint: Endpoint } | { kind: 'unknown'; reason: string } {
  const recorded = session.issuedFor?.authEndpoint ?? session.authEndpoint;
  if (!recorded) return { kind: 'unknown', reason: NO_ISSUER };
  try {
    return { kind: 'known', endpoint: checkedEndpoint('auth', recorded) };
  } catch (err) {
    if (!(err instanceof EndpointError)) throw err;
    return { kind: 'unknown', reason: `${err.message} So its key was not sent there to be revoked; it stays valid until it expires, unless you revoke it in the app.` };
  }
}

/**
 * Revoke a stored session's key at its issuer with the session's own bearer; never throws. When that bearer is the key
 * and the backend refuses it as unauthenticated, the key was revoked or ended already.
 */
async function revokeStoredKey(session: AccountSession): Promise<KeyRevocation> {
  if (!session.keyId) return { kind: 'absent' };
  const issuer = issuerOf(session);
  if (issuer.kind === 'unknown') return { kind: 'failed', keyId: session.keyId, reason: issuer.reason };
  const keyRefused = (err: unknown): boolean => session.apiKey !== undefined && errorCodes(err).includes('UNAUTHENTICATED');
  return revokeKey(session.keyId, keyClient(issuer.endpoint, session.apiKey ?? session.accessToken).revoke, keyRefused);
}

/**
 * The stored bearer is the key: the password sign-in that made it is ended
 * on the server once the key exists, so its token works nowhere.
 */
const withKey = (session: AccountSession, key: MintedApiKey): AccountSession => ({
  ...session,
  accessToken: key.apiKey,
  accessTokenExpiresAt: key.apiKeyExpiresAt,
  apiKey: key.apiKey,
  keyId: key.keyId,
  apiKeyExpiresAt: key.apiKeyExpiresAt
});

/** A person signed in with the password: a bearer session on the server until `endSignIn` ends it. */
export interface PasswordSignIn {
  userId: string;
  email: string;
  accessToken: string;
  accessTokenExpiresAt?: string;
}

/** Where the code of a second factor comes from: the backend emails or texts it, or the person's authenticator app shows it. */
export type CodeMethod = 'email' | 'sms' | 'totp';

/**
 * A password sign-in that waits for its second factor: the backend accepted the password, and the code completes the
 * sign-in at the same auth endpoint, for the same email, within the backend's 10 minutes.
 */
export interface SignInChallenge {
  authEndpoint: string;
  email: string;
  userId: string;
  token: string;
  method: CodeMethod;
}

/** What proves the person to a sign-in: the password, or the code of the challenge a password sign-in started. */
export type SignInProof = { password: string } | { challenge: SignInChallenge; code: string };

/** The backend accepted the password, and the account has a second factor: `challenge` waits for its code. */
export class SecondFactorRequired extends SignInError {
  constructor(readonly challenge: SignInChallenge) {
    super('second-factor-required', `The account ${challenge.email} needs the code of its second factor to finish the sign-in.`);
    this.name = 'SecondFactorRequired';
  }
}

// The methods the backend sends a code by, in the order a sign-in tries them.
const SENT_METHODS = ['email', 'sms'] as const;

/**
 * Start the second factor of a challenged sign-in: an authenticator app needs nothing sent, else the backend sends a
 * code by the first method the account has on. An account with none of them (a security key only) can't finish here.
 */
async function startChallenge(authEndpoint: Endpoint, waiting: Omit<SignInChallenge, 'method'>, totp: boolean): Promise<SignInChallenge> {
  if (totp) return { ...waiting, method: 'totp' };
  const client = auth.createClient({ endpoint: authEndpoint, fetch: trackedFetch(authEndpoint).fetch });
  for (const method of SENT_METHODS) {
    const request = client.mutation
      .sendMfaChallengeCode({ input: { userId: waiting.userId, mfaChallengeToken: waiting.token, mfaMethod: method } }, { select: { result: true } })
      .unwrap();
    let sent: unknown;
    try {
      sent = ((await request) as { sendMfaChallengeCode?: { result?: unknown } } | undefined)?.sendMfaChallengeCode?.result;
    } catch (err) {
      if (errorCodes(err).includes('MFA_METHOD_NOT_ENABLED')) continue;
      throw signInFailure(err, authEndpoint, undefined);
    }
    if (sent !== true) {
      // The backend answers false, not an error, to a resend within its cooldown, a locked account or network, and an unverified address.
      throw new SignInError(
        'refused',
        `The server at ${authEndpoint} sent no new code for the second factor: it sends none shortly after the last one, and none while the account or this network is locked out. Wait a little, then sign in with the password again.`,
        'MFA_CODE_NOT_SENT'
      );
    }
    return { ...waiting, method };
  }
  throw new SignInError(
    'second-factor-unsupported',
    `The account ${waiting.email} needs a second factor that gives no code to type, such as a security key, so it can't sign in here. Sign in through the app, or turn on email codes or an authenticator app for the account.`
  );
}

/** Finish a challenged sign-in with its code, which writes nothing. Throws a `SignInError`. */
async function completeChallenge(authEndpoint: Endpoint, challenge: SignInChallenge, code: string): Promise<PasswordSignIn> {
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .completeMfaChallenge(
      // No method for an authenticator app, so a backup code works there too.
      { input: { userId: challenge.userId, mfaChallengeToken: challenge.token, totpCode: code, ...(challenge.method === 'totp' ? {} : { mfaMethod: challenge.method }) } },
      { select: { result: { select: { outUserId: true, accessToken: true, accessTokenExpiresAt: true, deviceApprovalRequired: true } } } }
    )
    .unwrap();
  let record: { outUserId?: string | null; accessToken?: string | null; accessTokenExpiresAt?: string | null; deviceApprovalRequired?: boolean | null } | null | undefined;
  try {
    record = ((await request) as { completeMfaChallenge?: { result?: typeof record } } | undefined)?.completeMfaChallenge?.result;
  } catch (err) {
    const failure = signInFailure(err, authEndpoint, http.status());
    if (failure.code === 'INVALID_MFA_CHALLENGE' || failure.code === 'MFA_CHALLENGE_EXPIRED') {
      throw new SignInError('refused', `The sign-in of ${challenge.email} that waited for a code has ended: it lasts 10 minutes, and a code finishes it once. Sign in with the password again.`, failure.code);
    }
    throw failure;
  }
  if (record?.deviceApprovalRequired) {
    throw new SignInError('refused', `The server at ${authEndpoint} accepted the code, but this device must be approved before it signs in. Approve it in the app, then sign in again.`);
  }
  if (!record?.accessToken || record.outUserId !== challenge.userId) {
    throw new SignInError('invalid-credentials', `The server at ${authEndpoint} did not accept the code. Check it and try again within 10 minutes of the sign-in, or sign in with the password again for a new code.`);
  }
  return {
    userId: challenge.userId,
    email: challenge.email,
    accessToken: record.accessToken,
    ...(record.accessTokenExpiresAt ? { accessTokenExpiresAt: record.accessTokenExpiresAt } : {})
  };
}

/**
 * The sign-in `proof` gives at `authEndpoint`, which writes nothing: a password sign-in, or the code that finishes the
 * challenge one started there for `email`. Throws a `SignInError`; `SecondFactorRequired` when the password needs a code.
 */
export async function proofSignIn(authEndpoint: Endpoint, email: string, proof: SignInProof): Promise<PasswordSignIn> {
  if ('password' in proof) return passwordSignIn(authEndpoint, email, proof.password);
  const { challenge } = proof;
  const code = proof.code.trim();
  if (challenge.authEndpoint !== authEndpoint || challenge.email !== email.trim()) {
    throw new SignInError('invalid-input', `The code answers a sign-in of ${challenge.email} at ${challenge.authEndpoint}, not this one, so it was not sent. Sign in with the password again.`);
  }
  if (!code) throw new SignInError('invalid-input', 'The code of the second factor is required.');
  return completeChallenge(authEndpoint, challenge, code);
}

/** One password sign-in at `authEndpoint`, which writes nothing. Throws a `SignInError`; `SecondFactorRequired` when it needs a code. */
export async function passwordSignIn(authEndpoint: Endpoint, email: string, password: string): Promise<PasswordSignIn> {
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !password) throw new SignInError('invalid-input', 'Email and password are required.');
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .signIn({ input: { email: trimmedEmail, password } }, { select: SELECT })
    .unwrap();

  let record: AuthRecord | null | undefined;
  try {
    record = ((await request) as { signIn?: { result?: AuthRecord | null } } | undefined)?.signIn?.result;
  } catch (err) {
    throw signInFailure(err, authEndpoint, http.status());
  }
  if (record?.mfaRequired) {
    if (!record.userId || !record.mfaChallengeToken) {
      throw new SignInError('server-error', `The server at ${authEndpoint} asked for a second factor, but sent no challenge to answer. Retry later, or check the backend logs.`);
    }
    throw new SecondFactorRequired(await startChallenge(authEndpoint, { authEndpoint, email: trimmedEmail, userId: record.userId, token: record.mfaChallengeToken }, record.totpEnabled === true));
  }
  if (!record?.accessToken || !record.userId) {
    throw new SignInError('invalid-credentials', `The server at ${authEndpoint} rejected the email or the password.`);
  }
  return {
    userId: record.userId,
    email: trimmedEmail,
    accessToken: record.accessToken,
    ...(record.accessTokenExpiresAt ? { accessTokenExpiresAt: record.accessTokenExpiresAt } : {})
  };
}

/**
 * Ask `authEndpoint` for a new account of `email` with `password`, which stores nothing here. The backend answers the
 * same whether or not the address has an account already, so nothing here says which: an address that is new gets the
 * confirmation email, and the account signs in once its link is opened. Throws a `SignInError`.
 */
export async function signUp(authEndpoint: Endpoint, email: string, password: string): Promise<{ email: string }> {
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !password) throw new SignInError('invalid-input', 'Email and password are required.');
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .signUp({ input: { email: trimmedEmail, password } }, { select: { clientMutationId: true } })
    .unwrap();
  try {
    await request;
  } catch (err) {
    throw signInFailure(err, authEndpoint, http.status(), 'sign-up');
  }
  return { email: trimmedEmail };
}

/**
 * Ask `authEndpoint` to send the confirmation email of `email` again. False when the backend sent none: it sends none
 * to an address with no account, to one already confirmed, or shortly after the last one. Throws a `SignInError`.
 */
export async function resendConfirmation(authEndpoint: Endpoint, email: string): Promise<boolean> {
  const trimmedEmail = email.trim();
  if (!trimmedEmail) throw new SignInError('invalid-input', 'The email is required.');
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .sendVerificationEmail({ input: { email: trimmedEmail } }, { select: { result: true } })
    .unwrap();
  try {
    return ((await request) as { sendVerificationEmail?: { result?: boolean | null } } | undefined)?.sendVerificationEmail?.result === true;
  } catch (err) {
    throw signInFailure(err, authEndpoint, http.status(), 'request for the confirmation email');
  }
}

/** What a confirmation link carries: the address it confirms, by id, and the token mailed for it. */
export interface EmailConfirmation {
  emailId: string;
  token: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The address id and the token of a confirmation link, read from its `email_id` and `verification_token` parameters;
 * null when `link` is no URL or lacks either. A link copied from the HTML part of the mail writes `&amp;` between them.
 * Only the two parameters are read: the page the link opens is not asked.
 */
export function parseConfirmationLink(link: string): EmailConfirmation | null {
  let url: URL;
  try {
    url = new URL(link.trim().replaceAll('&amp;', '&'));
  } catch {
    return null;
  }
  const emailId = url.searchParams.get('email_id') ?? '';
  const token = url.searchParams.get('verification_token') ?? '';
  return UUID.test(emailId) && token ? { emailId, token } : null;
}

/** What the link of an invite email carries: the token mailed to the address, and the address when the link names it. */
export interface InviteLink {
  token: string;
  email?: string;
}

/**
 * The token of an invite link, read from its `invite_token` parameter, with the `email` beside it; null when `link` is
 * no URL or has no token. The token goes to the invited address alone, so holding the link shows the address is read.
 */
export function parseInviteLink(link: string): InviteLink | null {
  let url: URL;
  try {
    url = new URL(link.trim().replaceAll('&amp;', '&'));
  } catch {
    return null;
  }
  const token = url.searchParams.get('invite_token') ?? '';
  const email = url.searchParams.get('email')?.trim();
  return token ? { token, ...(email ? { email } : {}) } : null;
}

/**
 * Confirm the address of a confirmation link at `authEndpoint`, as the page the link opens would, with the `password`
 * the account signed up with: the backend switches a sign-up's password on only for a caller who also knows it. False
 * when the backend confirmed nothing, and it does not say which: the link is used, replaced or expired, or the
 * password is not the one of the sign-up. Throws a `SignInError`.
 */
export async function confirmEmail(authEndpoint: Endpoint, confirmation: EmailConfirmation, password: string): Promise<boolean> {
  if (!confirmation.emailId || !confirmation.token || !password) throw new SignInError('invalid-input', 'The confirmation link and the password are required.');
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .verifyEmail({ input: { emailId: confirmation.emailId, token: confirmation.token, password } }, { select: { result: true } })
    .unwrap();
  try {
    return ((await request) as { verifyEmail?: { result?: boolean | null } } | undefined)?.verifyEmail?.result === true;
  } catch (err) {
    throw signInFailure(err, authEndpoint, http.status(), 'confirmation of the email');
  }
}

/**
 * Ask `authEndpoint` to email a password reset link to `email`, which needs no sign-in. The backend answers the same
 * whether or not the address has an account, so nothing here says which. Throws a `SignInError`.
 */
export async function requestPasswordReset(authEndpoint: Endpoint, email: string): Promise<void> {
  const trimmedEmail = email.trim();
  if (!trimmedEmail) throw new SignInError('invalid-input', 'The email is required.');
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .forgotPassword({ input: { email: trimmedEmail } }, { select: { clientMutationId: true } })
    .unwrap();
  try {
    await request;
  } catch (err) {
    throw signInFailure(err, authEndpoint, http.status(), 'request for a password reset');
  }
}

/** What a password reset link carries: the account, by id, and the token mailed for it. */
export interface PasswordReset {
  userId: string;
  token: string;
}

/**
 * The account id and the token of a reset link, read from its `role_id` and `reset_token` parameters; null when `link`
 * is no URL or lacks either. A link copied from the HTML part of the mail writes `&amp;` between them.
 */
export function parseResetLink(link: string): PasswordReset | null {
  let url: URL;
  try {
    url = new URL(link.trim().replaceAll('&amp;', '&'));
  } catch {
    return null;
  }
  const userId = url.searchParams.get('role_id') ?? '';
  const token = url.searchParams.get('reset_token') ?? '';
  return UUID.test(userId) && token ? { userId, token } : null;
}

/**
 * Set a new password with a reset link at `authEndpoint`, which needs no sign-in, and ends every session and key of the
 * account. False when the backend reset nothing, and it does not say why: the link was used, replaced by a later one,
 * or has expired. Throws a `SignInError`.
 */
export async function resetPassword(authEndpoint: Endpoint, reset: PasswordReset, newPassword: string): Promise<boolean> {
  if (!newPassword) throw new SignInError('invalid-input', 'The new password is required.');
  const http = trackedFetch(authEndpoint);
  const request = auth.createClient({ endpoint: authEndpoint, fetch: http.fetch }).mutation
    .resetPassword({ input: { roleId: reset.userId, resetToken: reset.token, newPassword } }, { select: { result: true } })
    .unwrap();
  try {
    return ((await request) as { resetPassword?: { result?: boolean | null } } | undefined)?.resetPassword?.result === true;
  } catch (err) {
    throw signInFailure(err, authEndpoint, http.status(), 'password reset');
  }
}

/**
 * End a password sign-in's session on the server, so no bearer session is left behind. Throws, in our own words, when
 * the server does not end it: the session then ends at its own expiry. A caller to whom that does not matter ignores it.
 */
export async function endSignIn(authEndpoint: Endpoint, accessToken: string): Promise<void> {
  const client = auth.createClient({ endpoint: authEndpoint, headers: { Authorization: `Bearer ${accessToken}` }, fetch: trackedFetch(authEndpoint).fetch });
  try {
    await client.mutation.signOut({ input: {} }, { select: { clientMutationId: true } }).unwrap();
  } catch (err) {
    throw new Error(describeAuthError(err), { cause: err });
  }
}

/** The key request may have reached the backend, but its answer never came: the backend may have made the key. */
const keyAnswerLost = (err: unknown): NoAnswerError | undefined =>
  err instanceof BackendUnreachableError && err.cause instanceof NoAnswerError && err.cause.mayHaveArrived ? err.cause : undefined;

const KEY_MAY_EXIST =
  'The backend may have made the key all the same, and this computer never got it: it counts toward the live API keys of the account ' +
  `until it ends in ${API_KEY_DAYS} days. If a later sign-in says the account holds too many keys, revoke an ${API_KEY_NAME} key you do not use in the app.`;

/** The sign-in worked, but no key could be made, so nothing is stored. */
function noKeyFailure(err: unknown, authEndpoint: string): SignInError {
  const lost = keyAnswerLost(err);
  if (lost) {
    return new SignInError(
      'backend-unreachable',
      `The sign-in to ${authEndpoint} worked, but the answer to the request that makes its API key was lost (${lost.message}), so nothing was stored. ${KEY_MAY_EXIST}`
    );
  }
  const why = `The sign-in to ${authEndpoint} worked, but no API key could be made (${describeAuthError(err)}), so nothing was stored.`;
  if (isNetworkError(err)) return new SignInError('backend-unreachable', `${why} Retry the sign-in.`);
  if (err instanceof RedirectRefusedError) return new SignInError('server-error', why, `HTTP_${err.status}`);
  if (err instanceof BackendStatusError) return new SignInError(transportKind(err), `${why} Retry the sign-in later.`, `HTTP_${err.status}`);
  const code = errorCodes(err)[0];
  if (code === 'API_KEY_LIMIT_REACHED') {
    return new SignInError(
      'refused',
      `${why} The account holds as many live API keys as the backend allows: sign out of this backend first, which revokes the key this computer holds, or revoke a key you no longer use in the app, then sign in again.`,
      code
    );
  }
  if (code) return new SignInError('refused', `${why} Revoke an API key you no longer use in the app, or check that API keys are on, then sign in again.`, code);
  return new SignInError('server-error', `${why} Retry later, or check the backend logs.`);
}

/** A sign-in that failed before its commit, in the caller's terms: the store is as it was, and `undone` says what was given back. */
function signInFailed({ step, cause, undone, stopped }: StepFailure, authEndpoint: string, context: string): Error {
  const tail = undoneText(undone);
  const withTail = (message: string): string => (tail ? `${message} ${tail}` : message);
  if (stopped) {
    if (step === 'sign in') return new OperationStoppedError('The sign-in was stopped before the backend answered it, so nothing was stored.');
    if (step === 'make an API key') return new OperationStoppedError(withTail(`The sign-in was stopped while the backend made its API key, so nothing was stored. ${KEY_MAY_EXIST}`));
    return new OperationStoppedError(withTail('The sign-in was stopped before it was stored, so nothing was stored.'));
  }
  switch (step) {
  case 'sign in':
    return cause instanceof Error ? cause : new Error(errorText(cause));
  case 'make an API key': {
    const failure = noKeyFailure(cause, authEndpoint);
    return new SignInError(failure.kind, withTail(failure.message), failure.code);
  }
  default:
    return new Error(withTail(`Storing the sign-in under the context "${context}" failed (${errorText(cause)}), so nothing was stored. Check that the store can be written, then sign in again.`), { cause });
  }
}

export interface SignInResult {
  session: AccountSession;
  context: string;
  /** The key of the session this sign-in replaced, revoked once the new session is stored. */
  previousKey: KeyRevocation;
}

/**
 * Shared atomic sign-in pipeline (`Operation`):
 *
 *   check the store -> authenticate [undo: end it] -> make a key [undo: revoke it] -> store the endpoints [undo: put
 *   the old ones back] -> choose the context [undo: choose the old one] -> COMMIT: store the session
 *   -> revoke the replaced key -> end the temporary sign-in
 */
export async function signInWithOperation({
  store,
  backend,
  context = contextNameFor(backend),
  signal,
  authenticate
}: {
  store: ConfigStore;
  backend: BackendConfig;
  context?: string;
  signal?: AbortSignal;
  authenticate: () => Promise<PasswordSignIn>;
}): Promise<SignInResult> {
  const { authEndpoint } = backend;
  const conflict = backendConflict(store, backend, context, { replacing: true });
  if (conflict) throw conflict;
  const op = new Operation((failure) => signInFailed(failure, authEndpoint, context), signal);

  const signedIn = await op.step('sign in', authenticate, {
    run: (fresh) => endSignIn(authEndpoint, fresh.accessToken),
    undone: 'The sign-in was ended.',
    notUndone: (_fresh, reason) => `The sign-in could not be ended (${reason}); it ends by itself when its session expires.`
  });
  const issuer = keyClient(authEndpoint, signedIn.accessToken);
  const minted = await op.step('make an API key', () => issuer.mint(), {
    run: (key) => issuer.revoke(key.keyId),
    undone: 'The new key was revoked again.',
    notUndone: (key, reason) => `The new key ${key.keyId} could not be revoked (${reason}); revoke it in the app.`
  });
  const storedContext = store.loadContext(context);
  await op.step('store the endpoints', () => writeBackend(store, backend, context), {
    run: () => restoreBackend(store, context, storedContext),
    undone: '',
    notUndone: (_value, reason) => `The old endpoints of "${context}" could not be put back (${reason}); store them again.`
  });
  const settings = store.loadSettings();
  await op.step('choose the context', () => selectBackend(store, context), {
    run: () => store.saveSettings(settings),
    undone: '',
    notUndone: (_value, reason) => `The context chosen before could not be chosen again (${reason}); choose it again.`
  });
  const session = withKey({ ...signedIn, signedInAt: Date.now(), issuedFor: backend }, minted);
  const previous = await op.commit('store the session', () => {
    const replaced = loadSession(store, context);
    saveSession(store, session, context);
    return replaced;
  });

  // The same account on the same auth plane revokes the replaced key with its new sign-in; anyone else with that key's own bearer.
  let previousKey: KeyRevocation = { kind: 'absent' };
  if (previous?.keyId) {
    const sameAccount = previous.userId === signedIn.userId && (previous.issuedFor?.authEndpoint ?? previous.authEndpoint) === authEndpoint;
    previousKey = sameAccount ? await revokeKey(previous.keyId, issuer.revoke) : await revokeStoredKey(previous);
  }
  await op.settle('end the sign-in session', () => endSignIn(authEndpoint, signedIn.accessToken), (): void => undefined);
  return { session, context, previousKey };
}

/**
 * Sign in to `backend` with email and password, and mint the person's 30-day API key inside the fresh step-up
 * window, as one operation (`Operation`):
 *
 *   check the store -> sign in [undo: end it] -> make a key [undo: revoke it] -> store the endpoints [undo: put
 *   the old ones back] -> choose the context [undo: choose the old one] -> COMMIT: store the session
 *   -> revoke the replaced key -> end the password sign-in
 *
 * So it stores a new session with a new key, or changes nothing, and a key is revoked only after its replacement is
 * stored. A context the session cannot be filed under is refused before anything is sent (`ContextInUseError`). A
 * failed sign-in, or one that makes no key, throws a `SignInError`.
 */
export async function signIn({
  store,
  backend,
  context = contextNameFor(backend),
  email,
  signal,
  ...proof
}: {
  store: ConfigStore;
  backend: BackendConfig;
  /** The context to file the session under. Default: `contextNameFor(backend)`. */
  context?: string;
  email: string;
  /** Once it aborts, nothing more is sent or stored: what was made on the backend is given back, and an `OperationStoppedError` says what is left. */
  signal?: AbortSignal;
} & SignInProof): Promise<SignInResult> {
  return signInWithOperation({
    store,
    backend,
    context,
    signal,
    authenticate: () => proofSignIn(backend.authEndpoint, email, proof as SignInProof)
  });
}

// A challenge waits in the cache only for the run that gives its code: one file per context, by auth endpoint.
const challengeFile = (store: ConfigStore, context: string): string => path.join(storeDirs(store).cache, 'sign-in', `${checkContextName(context)}.json`);

function readChallenges(store: ConfigStore, context: string): Record<string, SignInChallenge> {
  try {
    const value = JSON.parse(fs.readFileSync(challengeFile(store, context), 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function writeChallenges(store: ConfigStore, context: string, challenges: Record<string, SignInChallenge>): void {
  if (Object.keys(challenges).length) writeAtomic(challengeFile(store, context), JSON.stringify(challenges), 'replace');
  else fs.rmSync(challengeFile(store, context), { force: true });
}

/**
 * Keep `challenge` under `context` (mode 0600) for a later run that has its code: a run without a terminal can't ask
 * for it. It replaces the one kept for the same auth endpoint.
 */
export function saveSignInChallenge(store: ConfigStore, context: string, challenge: SignInChallenge): void {
  writeChallenges(store, context, { ...readChallenges(store, context), [challenge.authEndpoint]: challenge });
}

/** The challenge kept under `context` for `authEndpoint`, or null. */
export function loadSignInChallenge(store: ConfigStore, context: string, authEndpoint: string): SignInChallenge | null {
  const challenge = readChallenges(store, context)[authEndpoint];
  return challenge?.authEndpoint === authEndpoint && typeof challenge.token === 'string' && typeof challenge.userId === 'string' ? challenge : null;
}

/** Drop the challenge kept under `context` for `authEndpoint`, once it can't finish a sign-in anymore. */
export function clearSignInChallenge(store: ConfigStore, context: string, authEndpoint: string): void {
  const challenges = readChallenges(store, context);
  delete challenges[authEndpoint];
  writeChallenges(store, context, challenges);
}

/** Where a sign-in goes: a backend and the context to file it under (null: its default name), or why there is none. */
export type SignInTarget =
  | { kind: 'target'; backend: BackendConfig; context: string | null; from: 'environment' | 'context'; siteOriginOverride?: string }
  /** No configured backend is chosen. */
  | { kind: 'no-backend' }
  /** The session names a backend that cannot be used; `sessionProblem(session)` says why and what to do. */
  | { kind: 'unusable'; session: Extract<PersonSession, { kind: 'incomplete-backend' | 'invalid-backend' | 'invalid-override' | 'conflict' }> };

interface TargetOptions {
  /** An api endpoint the person gave. */
  api?: string;
  /** The configured context to sign in to. */
  context?: string;
  env?: ConstructiveEnv;
  store?: ConfigStore;
}

/**
 * The one choice of where a sign-in goes, for every binary. The backend the session resolves to (the environment's,
 * else the context's) is the target with all its explicit planes, also when `api` names its API endpoint.
 */
export function signInTarget(options: TargetOptions & { api: string }): Extract<SignInTarget, { kind: 'target' }>;
export function signInTarget(options: TargetOptions): SignInTarget;
export function signInTarget({ api, context, env, store }: TargetOptions): SignInTarget {
  const state = resolveSession({ context, env, store });
  switch (state.kind) {
  case 'signed-in':
  case 'signed-out':
  case 'issuer-mismatch':
    if (api === undefined || api.trim() === state.backend.apiEndpoint) {
      const { siteOriginOverride } = state;
      return {
        kind: 'target',
        backend: state.backend,
        context: state.context,
        from: state.source === 'env' ? 'environment' : 'context',
        ...(siteOriginOverride ? { siteOriginOverride } : {})
      };
    }
    break;
  case 'no-backend':
    if (api === undefined) return { kind: 'no-backend' };
    break;
  case 'incomplete-backend':
  case 'invalid-backend':
  case 'invalid-override':
  case 'conflict':
    if (api === undefined) return { kind: 'unusable', session: state };
    break;
  default: {
    const unknown: never = state;
    throw new Error(`Unknown session state ${JSON.stringify(unknown)}.`);
  }
  }
  checkedEndpoint('api', api!);
  throw new EndpointError('missing-endpoint', 'auth', 'No configured backend matches this API endpoint. Add a context with its explicit endpoint URLs before signing in.');
}

export type SignOutResult =
  | { kind: 'not-signed-in'; context: string | null }
  /** The session comes from the environment: nothing is stored to remove. */
  | { kind: 'from-environment' }
  | { kind: 'cleared'; context: string; key: KeyRevocation };

/** The name of the agent whose session this is, usable or not, or null for a person's session. */
function agentOf(session: Session): string | null {
  if (session.kind === 'agent-unusable') return session.agent;
  return session.kind === 'signed-in' && session.source === 'agent' ? session.agent.name : null;
}

/**
 * Sign out of exactly the session `resolveSession` gave: clear what is stored under its context, then revoke its API
 * key at the auth endpoint that issued it, with its own bearer. The session is cleared in every state, also when the
 * context cannot be used, the issuer is not recorded or the revoke fails; `key` says what happened to the key, and a
 * key that was not revoked stays valid until it ends. Throws the problem of an `invalid-override` or `conflict`
 * session. Prints nothing.
 */
export async function signOut({ store, session }: { store: ConfigStore; session: PersonSession }): Promise<SignOutResult> {
  if (session.kind === 'invalid-override' || session.kind === 'conflict') throw new Error(sessionProblem(session));
  // An agent's session, usable or not, carries the person's context, so going on would revoke the person's key and
  // clear their sign-in. The type refuses one; this refuses it from a caller the compiler did not check.
  const agent = agentOf(session);
  if (agent) {
    throw new Error(
      `signOut ends the person's sign-in, and this is the session of the agent "${agent}", so nothing was signed out. ` +
        "Pass the person's session to sign them out, or remove the agent with removeAgent to end its key."
    );
  }
  if (session.kind === 'signed-in' && session.source === 'env') return { kind: 'from-environment' };
  // Only CONSTRUCTIVE_API_ENDPOINT, naming another backend than the stored one: nothing is signed in there.
  if (session.kind === 'signed-out' && session.source === 'env') return { kind: 'not-signed-in', context: null };
  const context = 'context' in session ? session.context : null;
  if (!context || !store.getCredentials(context)) return { kind: 'not-signed-in', context };
  const stored = loadSession(store, context);
  if (session.kind === 'signed-in' && (
    !stored || stored.userId !== session.account.userId ||
    stored.accessToken !== session.account.accessToken ||
    stored.apiKey !== (session.account.key.kind === 'active' ? session.account.key.apiKey : undefined)
  )) return { kind: 'not-signed-in', context };
  clearSession(store, context);
  return { kind: 'cleared', context, key: stored ? await revokeStoredKey(stored) : { kind: 'absent' } };
}

export type CredentialCheck =
  | { kind: 'accepted' }
  | { kind: 'rejected'; reason: string; code?: string }
  | { kind: 'unchecked'; reason: string };

/**
 * Ask the backend once whether the credential of a signed-in session is
 * accepted: `currentUser` at its auth endpoint, with the bearer the tools send
 * (the API key, else the access token), within the request time limit. Classified
 * by facts only: no answer is `unchecked`; HTTP 401 or 403 is `rejected`;
 * another non-2xx status is `unchecked`; `UNAUTHENTICATED` or `FORBIDDEN` is
 * `rejected`, another error code `unchecked`; no user, or another user, is
 * `rejected`. Never throws.
 */
export async function verifySession(session: Extract<Session, { kind: 'signed-in' }>): Promise<CredentialCheck> {
  const { authEndpoint } = session.backend;
  const bearer = session.account.key.kind === 'active' ? session.account.key.apiKey : session.account.accessToken;
  const http = trackedFetch(authEndpoint);
  const client = auth.createClient({ endpoint: authEndpoint, headers: { Authorization: `Bearer ${bearer}` }, fetch: http.fetch });
  let result: Awaited<ReturnType<ReturnType<typeof client.query.currentUser>['execute']>>;
  try {
    result = await client.query.currentUser({ select: { id: true } }).execute();
  } catch (err) {
    if (isNetworkError(err) || err instanceof RedirectRefusedError || err instanceof BackendStatusError) return { kind: 'unchecked', reason: describeAuthError(err) };
    return { kind: 'unchecked', reason: `The server at ${authEndpoint} gave an answer that could not be read (${describeAuthError(err)}).` };
  }
  const status = http.status();
  if (status === 401 || status === 403) return { kind: 'rejected', reason: `The server at ${authEndpoint} rejected the credential (HTTP ${status}).`, code: `HTTP_${status}` };
  if (status !== undefined && (status < 200 || status >= 300)) return { kind: 'unchecked', reason: `The server at ${authEndpoint} answered HTTP ${status}.` };
  if (!result.ok) {
    const codes = result.errors.map((error) => error.extensions?.code).filter((code): code is string => typeof code === 'string');
    const rejected = codes.find((code) => code === 'UNAUTHENTICATED' || code === 'FORBIDDEN');
    if (rejected) return { kind: 'rejected', reason: `The server at ${authEndpoint} rejected the credential (${rejected}).`, code: rejected };
    return { kind: 'unchecked', reason: `The server at ${authEndpoint} could not check the credential (${codes.join(', ') || 'no error code'}).` };
  }
  const id = (result.data as { currentUser?: { id?: string } | null })?.currentUser?.id;
  if (!id) return { kind: 'rejected', reason: `The server at ${authEndpoint} does not know the credential: it sees no signed-in user.` };
  if (id !== session.account.userId) return { kind: 'rejected', reason: `The credential belongs to another user than the session (${session.account.userId}).` };
  return { kind: 'accepted' };
}

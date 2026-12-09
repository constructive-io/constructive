export const API_KEY_NAME = 'agentic-cli';
export const API_KEY_ACCESS_LEVEL = 'full_access';
/** The second-factor level of every key this package makes: a `verified` key would pass every step-up check by itself. */
export const API_KEY_MFA_LEVEL: 'none' | 'verified' = 'none';
export const API_KEY_DAYS = 30;

/**
 * Ask the person to sign in again once their key is within a week of its end.
 * A new key needs a fresh password sign-in, which mints one, so nothing renews
 * a key on its own.
 */
export const SIGN_IN_AGAIN_WITHIN_MS = 1000 * 60 * 60 * 24 * 7;

export interface MintedApiKey {
  apiKey: string;
  keyId: string;
  apiKeyExpiresAt?: string;
}

export interface CreateApiKeyInputShape {
  keyName: string;
  accessLevel: string;
  mfaLevel: string;
  expiresIn: { days: number };
}

export function buildCreateApiKeyInput({ days }: { days: number }): CreateApiKeyInputShape {
  return {
    keyName: API_KEY_NAME,
    accessLevel: API_KEY_ACCESS_LEVEL,
    mfaLevel: API_KEY_MFA_LEVEL,
    expiresIn: { days }
  };
}

interface RawApiKeyRecord {
  apiKey?: string | null;
  keyId?: string | null;
  expiresAt?: string | null;
}

export function parseMintedKey(record: RawApiKeyRecord | null | undefined): MintedApiKey {
  if (!record?.apiKey || !record.keyId) {
    throw new Error('createApiKey returned no API key.');
  }
  return {
    apiKey: record.apiKey,
    keyId: record.keyId,
    ...(record.expiresAt ? { apiKeyExpiresAt: record.expiresAt } : {})
  };
}

/** Whether a key that ends at `expiresAt` has ended or ends within `withinMs`, so the person should sign in again. */
export function keyEndsSoon({
  expiresAt,
  now = Date.now(),
  withinMs = SIGN_IN_AGAIN_WITHIN_MS
}: {
  expiresAt: string | undefined;
  now?: number;
  withinMs?: number;
}): boolean {
  if (!expiresAt) return false;
  const expires = Date.parse(expiresAt);
  if (Number.isNaN(expires)) return false;
  return expires - now <= withinMs;
}

/** What happened to the key a new one replaces. */
export type KeyRevocation =
  | { kind: 'absent' }
  | { kind: 'revoked'; keyId: string }
  /** The backend refused the key as the bearer of its own revoke: it was revoked, or it ended, before. */
  | { kind: 'already-ended'; keyId: string }
  | { kind: 'failed'; keyId: string; reason: string };

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Revoke `keyId`; never throws. `ended` tells a failure that shows the key was gone already. */
export async function revokeKey(keyId: string | undefined, revoke: (keyId: string) => Promise<void>, ended: (err: unknown) => boolean = () => false): Promise<KeyRevocation> {
  if (!keyId) return { kind: 'absent' };
  try {
    await revoke(keyId);
    return { kind: 'revoked', keyId };
  } catch (err) {
    return ended(err) ? { kind: 'already-ended', keyId } : { kind: 'failed', keyId, reason: errorText(err) };
  }
}

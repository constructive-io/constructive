import { API_KEY_NAME, buildCreateApiKeyInput, keyEndsSoon, parseMintedKey, SIGN_IN_AGAIN_WITHIN_MS } from '../src/api-key';

describe('buildCreateApiKeyInput', () => {
  it('names the key agentic-cli with full access and no MFA', () => {
    expect(buildCreateApiKeyInput({ days: 30 })).toEqual({
      keyName: API_KEY_NAME,
      accessLevel: 'full_access',
      mfaLevel: 'none',
      expiresIn: { days: 30 }
    });
    expect(API_KEY_NAME).toBe('agentic-cli');
  });
});

describe('parseMintedKey', () => {
  it('returns the minted key and maps expiresAt', () => {
    expect(parseMintedKey({ apiKey: 'k', keyId: 'id', expiresAt: '2031-01-01' })).toEqual({
      apiKey: 'k',
      keyId: 'id',
      apiKeyExpiresAt: '2031-01-01'
    });
    expect(parseMintedKey({ apiKey: 'k', keyId: 'id' })).toEqual({ apiKey: 'k', keyId: 'id' });
  });

  it('throws when the backend returns no secret', () => {
    expect(() => parseMintedKey(undefined)).toThrow('createApiKey returned no API key.');
    expect(() => parseMintedKey({ keyId: 'id' })).toThrow('createApiKey returned no API key.');
  });
});

describe('keyEndsSoon', () => {
  const now = Date.parse('2026-08-03T00:00:00Z');

  it('is false without an expiry or with an unparsable one', () => {
    expect(keyEndsSoon({ expiresAt: undefined, now })).toBe(false);
    expect(keyEndsSoon({ expiresAt: 'garbage', now })).toBe(false);
  });

  it('is true at or inside the 7-day window, false outside', () => {
    const at = (deltaMs: number) => new Date(now + deltaMs).toISOString();
    expect(keyEndsSoon({ expiresAt: at(SIGN_IN_AGAIN_WITHIN_MS), now })).toBe(true);
    expect(keyEndsSoon({ expiresAt: at(SIGN_IN_AGAIN_WITHIN_MS + 1000), now })).toBe(false);
    expect(keyEndsSoon({ expiresAt: at(-1000), now })).toBe(true);
  });
});

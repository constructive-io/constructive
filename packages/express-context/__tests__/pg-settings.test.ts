import type { Pool } from 'pg';

import { buildPgSettings, isReadOnlyCredential, readOnlyPgSettings, withoutReadOnly } from '../src/pg-settings';
import type { ApiStructure, ConstructiveAPIToken } from '../src/types';

const api: ApiStructure = {
  apiId: '6c9997a4-591b-4cb3-9313-4ef45d6f134e',
  tenantPool: {} as Pool,
  anonRole: 'anonymous',
  roleName: 'authenticated',
  schema: ['public'],
  domains: [],
  databaseId: '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9',
  isPublic: true
};

describe('buildPgSettings — jwt.claims.api_id provenance', () => {
  it('sets jwt.claims.api_id from the resolved api for anonymous requests', () => {
    const settings = buildPgSettings({ api, token: null, requestId: 'r1' });

    expect(settings['jwt.claims.api_id']).toBe(api.apiId);
    expect(settings['role']).toBe('anonymous');
  });

  it('sets jwt.claims.api_id from the resolved api for authenticated requests', () => {
    const token = { user_id: 'u1' } as ConstructiveAPIToken;
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings['jwt.claims.api_id']).toBe(api.apiId);
    expect(settings['role']).toBe('authenticated');
    expect(settings['jwt.claims.user_id']).toBe('u1');
  });

  it('omits jwt.claims.api_id when the api has no apiId (non-API surface)', () => {
    const settings = buildPgSettings({
      api: { ...api, apiId: undefined },
      token: null,
      requestId: 'r1'
    });

    expect(settings['jwt.claims.api_id']).toBeUndefined();
  });

  it('is derived only from the resolved api, never from the token', () => {
    const token = {
      user_id: 'u1',
      api_id: 'attacker-controlled'
    } as unknown as ConstructiveAPIToken;
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings['jwt.claims.api_id']).toBe(api.apiId);
  });
});

describe('buildPgSettings — agent-auth claims (intent, session lineage)', () => {
  it('maps intent, root_session_id and parent_session_id from the token', () => {
    const token: ConstructiveAPIToken = {
      user_id: 'u1',
      session_id: 's-child',
      root_session_id: 's-root',
      parent_session_id: 's-parent',
      intent: 'deploy:preview'
    };
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings['jwt.claims.session_id']).toBe('s-child');
    expect(settings['jwt.claims.root_session_id']).toBe('s-root');
    expect(settings['jwt.claims.parent_session_id']).toBe('s-parent');
    expect(settings['jwt.claims.intent']).toBe('deploy:preview');
  });

  it('omits the lineage/intent GUCs when the token does not carry them', () => {
    const token: ConstructiveAPIToken = { user_id: 'u1', session_id: 's1' };
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings).not.toHaveProperty('jwt.claims.root_session_id');
    expect(settings).not.toHaveProperty('jwt.claims.parent_session_id');
    expect(settings).not.toHaveProperty('jwt.claims.intent');
  });

  it('omits them for anonymous requests', () => {
    const settings = buildPgSettings({ api, token: null, requestId: 'r1' });

    expect(settings).not.toHaveProperty('jwt.claims.root_session_id');
    expect(settings).not.toHaveProperty('jwt.claims.parent_session_id');
    expect(settings).not.toHaveProperty('jwt.claims.intent');
  });
});

describe('buildPgSettings — jwt.claims.principal_id', () => {
  it('names the user as the acting principal of an ordinary session', () => {
    const token = { user_id: 'u1' } as ConstructiveAPIToken;
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings['jwt.claims.principal_id']).toBe('u1');
  });

  it('keeps the principal a credential names over its user', () => {
    const token = { user_id: 'u1', principal_id: 'p1' } as ConstructiveAPIToken;
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings['jwt.claims.user_id']).toBe('u1');
    expect(settings['jwt.claims.principal_id']).toBe('p1');
  });

  it('sets no principal for an anonymous request', () => {
    const settings = buildPgSettings({ api, token: null, requestId: 'r1' });

    expect(settings['jwt.claims.principal_id']).toBeUndefined();
  });
});

// pgSettings are applied inside the transaction they govern, where only
// `transaction_read_only` changes it; `default_transaction_read_only` would
// leave a read_only credential able to write.
describe('read_only credentials', () => {
  it('make the request transaction read-only', () => {
    const token: ConstructiveAPIToken = { user_id: 'u1', access_level: 'read_only' };
    const settings = buildPgSettings({ api, token, requestId: 'r1' });

    expect(settings['transaction_read_only']).toBe('on');
    expect(settings).not.toHaveProperty('default_transaction_read_only');
  });

  it('leave a full_access credential, and an anonymous request, read-write', () => {
    const token: ConstructiveAPIToken = { user_id: 'u1', access_level: 'full_access' };

    expect(buildPgSettings({ api, token, requestId: 'r1' })).not.toHaveProperty('transaction_read_only');
    expect(buildPgSettings({ api, token: null, requestId: 'r1' })).not.toHaveProperty('transaction_read_only');
  });

  it('isReadOnlyCredential is true only for read_only', () => {
    expect(isReadOnlyCredential({ access_level: 'read_only' })).toBe(true);
    expect(isReadOnlyCredential({ access_level: 'full_access' })).toBe(false);
    expect(isReadOnlyCredential({})).toBe(false);
    expect(isReadOnlyCredential(null)).toBe(false);
  });

  it('readOnlyPgSettings answers only for read_only', () => {
    expect(readOnlyPgSettings({ access_level: 'read_only' })).toEqual({ transaction_read_only: 'on' });
    expect(readOnlyPgSettings({ access_level: 'full_access' })).toEqual({});
    expect(readOnlyPgSettings({})).toEqual({});
    expect(readOnlyPgSettings(null)).toEqual({});
  });

  it('withoutReadOnly keeps the claims and drops only the read-only setting', () => {
    const settings = { role: 'authenticated', 'jwt.claims.user_id': 'u1', transaction_read_only: 'on' };

    expect(withoutReadOnly(settings)).toEqual({ role: 'authenticated', 'jwt.claims.user_id': 'u1' });
    expect(settings).toHaveProperty('transaction_read_only', 'on');
  });
});

import { createDbTools, type ProjectContext, type ToolsHost } from '@agentic-kit/db-tools';

import { createDataTokenExpiryPolicy } from '../src';
import {
  createDataTokenBroker,
  DATA_TOKEN_SKEW_MS,
  type DataAuthChange,
  toDbToolsDataAuthBroker,
  validAuthEndpoint
} from '../src/data-token-broker';

const NOW = 1_000_000;
const FRESH = NOW + DATA_TOKEN_SKEW_MS + 60 * 60_000;

const project = { databaseId: 'db', databaseName: 'app' } as ProjectContext;

function input(userId: string, token: string, expiresAt = FRESH) {
  return { userId, token, expiresAt, origin: 'sign-in' as const };
}

const bind = (host: ToolsHost) => createDbTools({ host }).resolveDataToken;

function setup() {
  let builder: string | undefined = 'owner';
  const broker = createDataTokenBroker({ builderUserId: () => builder, now: () => NOW });
  return { broker, setBuilder: (id: string | undefined) => (builder = id) };
}

test('harvest uses the broker clock and expiry boundary, not the host fallback', async () => {
  const expiryPolicy = createDataTokenExpiryPolicy({ now: () => NOW, skewMs: DATA_TOKEN_SKEW_MS });
  const broker = createDataTokenBroker({ expiryPolicy, builderUserId: () => 'owner' });
  let expiresAt = NOW + DATA_TOKEN_SKEW_MS;
  const resolveDataToken = bind({
    account: () => null,
    backendConfig: () => undefined,
    dataAuthBroker: toDbToolsDataAuthBroker(broker),
    dataTokenSkewMs: 0,
    previewToken: async () => ({
      accessToken: 'owner-token',
      userId: 'owner',
      accessTokenExpiresAt: new Date(expiresAt).toISOString()
    })
  });

  expect((await resolveDataToken(project)).failure?.code).toBe('app-signed-out');
  expect(broker.getActiveAccount('db')).toBeNull();
  expiresAt++;
  expect((await resolveDataToken(project)).token).toBe('owner-token');
  expect(broker.getActiveToken('db')?.token).toBe('owner-token');
  expect(broker.getBuilderToken('db')?.token).toBe('owner-token');
});

test('harvest returns a usable token without a user id even when the broker cannot store it', async () => {
  const broker = createDataTokenBroker();
  const resolveDataToken = bind({
    account: () => null,
    backendConfig: () => undefined,
    dataAuthBroker: toDbToolsDataAuthBroker(broker),
    previewToken: async () => ({ accessToken: 'preview-token' })
  });

  expect((await resolveDataToken(project)).token).toBe('preview-token');
  expect(broker.getActiveAccount('db')).toBeNull();
});

test('harvest is neither stored nor returned when the request origin callback switches realms', async () => {
  let realm = 'first';
  const broker = createDataTokenBroker({ realm: () => realm });
  const dataAuthBroker = toDbToolsDataAuthBroker(broker, {
    requestOrigin: () => {
      realm = 'second';
      return 'https://preview.example.test';
    }
  });
  const resolveDataToken = bind({
    account: () => null,
    backendConfig: () => undefined,
    dataAuthBroker,
    previewToken: async () => ({ accessToken: 'old-token', userId: 'user' })
  });

  expect((await resolveDataToken(project)).failure?.code).toBe('app-signed-out');
  expect(realm).toBe('second');
  expect(broker.exportState()).toEqual([]);
});

test.each(['switch', 'clear'])('does not adopt a pending harvest after a realm %s', async (action) => {
  let realm = 'first';
  const broker = createDataTokenBroker({ realm: () => realm });
  let finishPreview!: (token: { accessToken: string; userId: string }) => void;
  const preview = new Promise<{ accessToken: string; userId: string }>((resolve) => { finishPreview = resolve; });
  const resolveDataToken = bind({
    account: () => null,
    backendConfig: () => undefined,
    dataAuthBroker: toDbToolsDataAuthBroker(broker),
    previewToken: () => preview
  });

  const pending = resolveDataToken(project);
  if (action === 'switch') realm = 'second';
  else {
    broker.clearRealm();
    broker.adoptToken('other-db', input('user', 'new-generation'));
  }
  finishPreview({ accessToken: 'old-token', userId: 'user' });
  expect((await pending).failure?.code).toBe('app-signed-out');
  expect(broker.exportState().map(({ databaseId }) => databaseId)).not.toContain('db');
});

test('clearRealm drops both slots and rejections before notifying, without touching another realm', () => {
  let realm = 'first';
  const broker = createDataTokenBroker({ realm: () => realm, builderUserId: () => 'owner' });
  broker.adoptToken('db', input('owner', 'first-owner'));
  broker.adoptToken('other-db', input('app', 'rejected'));
  broker.signOut('other-db', 'rejected');
  realm = 'second';
  broker.adoptToken('db', input('owner', 'second-owner'));
  const seen: DataAuthChange[] = [];
  broker.onChange((change) => {
    expect(broker.exportState().map((saved) => saved.realm)).toEqual(['second']);
    expect(broker.exportBuilders().map((saved) => saved.realm)).toEqual(['second']);
    seen.push(change);
  });
  broker.clearRealm('first');
  broker.clearRealm('first');
  expect(seen).toEqual([
    { databaseId: 'db', origin: 'invalidate', realm: 'first' },
    { databaseId: 'other-db', origin: 'invalidate', realm: 'first' }
  ]);
  realm = 'first';
  expect(broker.isInvalidToken('other-db', 'rejected')).toBe(false);
});

test('an owner sign-in fills the shared and the builder slot', () => {
  const { broker } = setup();
  expect(broker.adoptToken('db', input('owner', 'owner-token'))).toBe(true);
  expect(broker.getActiveToken('db')?.token).toBe('owner-token');
  expect(broker.getBuilderToken('db')).toEqual({ token: 'owner-token', userId: 'owner' });
});

test('an app user replaces the shared slot and keeps the builder slot', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  broker.adoptToken('db', input('app-user', 'user-token'));
  expect(broker.getActiveToken('db')?.userId).toBe('app-user');
  expect(broker.getBuilderToken('db')?.token).toBe('owner-token');
});

test('signing out the app account keeps the builder slot', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  broker.signOut('db', 'owner-token');
  expect(broker.getActiveToken('db')).toBeNull();
  expect(broker.getBuilderToken('db')?.token).toBe('owner-token');
});

test('a shared builder token is rejected for app use after sign-out but remains usable by the builder', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  expect(broker.getBuilderAccount('db')?.token).toBe('owner-token');
  expect(broker.signOut('db', 'owner-token')?.token).toBe('owner-token');
  expect(broker.getActiveToken('db')).toBeNull();
  expect(broker.isInvalidToken('db', 'owner-token')).toBe(true);
  expect(broker.getBuilderToken('db')).toEqual({ token: 'owner-token', userId: 'owner' });
});

test('signing out another token leaves both slots alone', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  broker.adoptToken('db', input('app-user', 'user-token'));
  expect(broker.signOut('db', 'owner-token')).toBeNull();
  expect(broker.getActiveToken('db')?.token).toBe('user-token');
  expect(broker.getBuilderToken('db')?.token).toBe('owner-token');
});

test('the builder sign-in endpoint is kept and rounds trips through export', () => {
  const { broker } = setup();
  const authEndpoint = 'http://auth-db.localhost/graphql';
  broker.adoptBuilderToken('db', { ...input('owner', 'owner-token'), authEndpoint });
  const [saved] = broker.exportBuilders();
  const { broker: restored } = setup();
  restored.restoreBuilder(saved.databaseId, saved.account);
  expect(restored.getBuilderAccount('db')?.authEndpoint).toBe(authEndpoint);
});

test('invalidating the builder token clears only the matching slot', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  broker.adoptToken('db', input('app-user', 'user-token'));
  broker.invalidateToken('db', 'owner-token');
  expect(broker.getBuilderToken('db')).toBeNull();
  expect(broker.getActiveToken('db')?.token).toBe('user-token');
});

test('the builder token is null once the builder identity changes', () => {
  const { broker, setBuilder } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  setBuilder('someone-else');
  expect(broker.getBuilderToken('db')).toBeNull();
  setBuilder(undefined);
  expect(broker.getBuilderToken('db')).toBeNull();
});

test('a builder token within the default expiry skew is null', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token', NOW + DATA_TOKEN_SKEW_MS - 1));
  expect(broker.getBuilderToken('db')).toBeNull();
});

test('adoptBuilderToken fills only the builder slot', () => {
  const { broker } = setup();
  expect(broker.adoptBuilderToken('db', input('owner', 'owner-token'))).toBe(true);
  expect(broker.getBuilderToken('db')?.token).toBe('owner-token');
  expect(broker.getActiveToken('db')).toBeNull();
});

test('adoptBuilderToken refuses another user, an invalidated token, and no change', () => {
  const { broker } = setup();
  expect(broker.adoptBuilderToken('db', input('app-user', 'user-token'))).toBe(false);
  broker.invalidateToken('db', 'bad-token');
  expect(broker.adoptBuilderToken('db', input('owner', 'bad-token'))).toBe(false);
  expect(broker.adoptBuilderToken('db', input('owner', 'owner-token'))).toBe(true);
  expect(broker.adoptBuilderToken('db', input('owner', 'owner-token'))).toBe(false);
});

test('a sign-in filling both slots emits one event', () => {
  const { broker } = setup();
  const change = jest.fn();
  broker.onChange(change);
  broker.adoptToken('db', input('owner', 'owner-token'));
  expect(change.mock.calls).toEqual([[{ databaseId: 'db', origin: 'sign-in' }]]);
});

test('readopting the same token refreshes app account fields without updating the builder or notifying', () => {
  const { broker } = setup();
  const token = input('owner', 'owner-token');
  broker.adoptToken('db', { ...token, email: 'old@example.test', rememberMe: false });
  const change = jest.fn();
  broker.onChange(change);

  expect(broker.adoptToken('db', {
    ...token, email: 'new@example.test', expiresAt: FRESH + 1, rememberMe: true
  })).toBe(false);
  expect(broker.getActiveAccount('db')).toMatchObject({
    email: 'new@example.test', expiresAt: FRESH + 1, rememberMe: true
  });
  expect(broker.getBuilderAccount('db')).toMatchObject({
    email: 'old@example.test', expiresAt: FRESH, rememberMe: false
  });
  expect(change).not.toHaveBeenCalled();
});

test('only the app slot records request origins and retains them across reads of the same token', () => {
  const { broker } = setup();
  const token = input('owner', 'owner-token');
  const authEndpoint = 'https://auth.example.test/graphql';
  const requestOrigin = 'https://app.example.test';
  broker.adoptToken('db', { ...token, authEndpoint, requestOrigin, rememberMe: false });
  expect(broker.getBuilderAccount('db')).toMatchObject({ authEndpoint });
  expect(broker.getBuilderAccount('db')).not.toHaveProperty('requestOrigin');

  expect(broker.adoptToken('db', {
    ...token, authEndpoint: 'https://other-auth.example.test/graphql'
  })).toBe(false);
  expect(broker.getActiveAccount('db')).toMatchObject({ requestOrigin, authEndpoint });

  const newOrigin = 'https://other-app.example.test';
  expect(broker.adoptToken('db', { ...token, requestOrigin: newOrigin })).toBe(true);
  expect(broker.getActiveAccount('db')).toMatchObject({ requestOrigin: newOrigin, authEndpoint });
  expect(broker.getBuilderAccount('db')).not.toHaveProperty('requestOrigin');

  expect(broker.adoptToken('db', input('owner', 'new-token'))).toBe(true);
  for (const account of [broker.getActiveAccount('db'), broker.getBuilderAccount('db')]) {
    expect(account).toMatchObject({ token: 'new-token', rememberMe: false });
    expect(account).not.toHaveProperty('requestOrigin');
    expect(account).not.toHaveProperty('authEndpoint');
  }
});

test('exportBuilders and restoreBuilder carry the builder slot', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  const [saved] = broker.exportBuilders();
  const { broker: restored } = setup();
  restored.restoreBuilder(saved.databaseId, saved.account);
  expect(restored.getBuilderToken('db')?.token).toBe('owner-token');
});

test('restoring refuses a session that ended while the store loaded', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  const [savedAccount] = broker.exportState();
  const [savedBuilder] = broker.exportBuilders();
  expect(broker.endSessions('db', null).map((account) => account.token)).toEqual(['owner-token']);
  broker.restoreState('db', savedAccount.account);
  broker.restoreBuilder('db', savedBuilder.account);
  expect(broker.getActiveAccount('db')).toBeNull();
  expect(broker.getBuilderAccount('db')).toBeNull();
});

test('ending the owner sessions drops the builder, keeps an app user, and refuses the owner token', () => {
  const { broker } = setup();
  broker.adoptToken('db', input('owner', 'owner-token'));
  broker.adoptToken('db', input('app-user', 'user-token'));
  const ended = broker.endSessions('db', 'owner');
  expect(ended.map((account) => account.token)).toEqual(['owner-token']);
  expect(broker.getBuilderToken('db')).toBeNull();
  expect(broker.getActiveToken('db')?.userId).toBe('app-user');
  expect(broker.adoptToken('db', input('owner', 'owner-token'))).toBe(false);
});

test('ending all sessions empties both slots and reports a sign-out', () => {
  const { broker } = setup();
  const change = jest.fn();
  broker.onChange(change);
  broker.adoptToken('db', input('owner', 'owner-token'));
  broker.adoptToken('db', input('app-user', 'user-token'));
  const ended = broker.endSessions('db', null);
  expect(ended.map((account) => account.token).sort()).toEqual(['owner-token', 'user-token']);
  expect(broker.getActiveAccount('db')).toBeNull();
  expect(broker.getBuilderAccount('db')).toBeNull();
  expect(change).toHaveBeenLastCalledWith({ databaseId: 'db', origin: 'sign-out' });
});

test('both token readers apply the injected clock and skew at the expiry boundary', () => {
  let now = NOW;
  const broker = createDataTokenBroker({ now: () => now, skewMs: 10, builderUserId: () => 'owner' });
  broker.adoptToken('db', input('owner', 'token', NOW + 11));
  expect(broker.getActiveToken('db')?.token).toBe('token');
  expect(broker.getBuilderToken('db')?.token).toBe('token');
  now++;
  expect(broker.getActiveToken('db')).toBeNull();
  expect(broker.getBuilderToken('db')).toBeNull();
});

test('the configured rejection history is bounded and scoped to the database', () => {
  const broker = createDataTokenBroker({ maxRejectedTokens: 2 });
  broker.invalidateToken('db', 'first');
  broker.invalidateToken('db', 'second');
  broker.invalidateToken('db', 'first');
  broker.invalidateToken('db', 'third');
  expect(broker.isInvalidToken('db', 'first')).toBe(false);
  expect(broker.isInvalidToken('db', 'second')).toBe(true);
  expect(broker.isInvalidToken('db', 'third')).toBe(true);
  expect(broker.isInvalidToken('other-db', 'third')).toBe(false);
});

test('realms isolate app accounts, builders and rejected tokens for the same database ID', () => {
  let realm = 'first';
  const broker = createDataTokenBroker({ realm: () => realm, builderUserId: () => 'owner', now: () => NOW });
  broker.adoptToken('db', input('owner', 'first-owner'));
  broker.adoptToken('db', input('guest', 'first-guest'));
  broker.invalidateToken('db', 'declined');

  realm = 'second';
  expect(broker.getActiveAccount('db')).toBeNull();
  expect(broker.getBuilderAccount('db')).toBeNull();
  expect(broker.isInvalidToken('db', 'declined')).toBe(false);
  expect(broker.getState('db')).toEqual({ databaseId: 'db', realm: 'second', account: null });
  expect(broker.adoptToken('db', input('owner', 'declined'))).toBe(true);

  realm = 'first';
  expect(broker.getActiveToken('db')?.token).toBe('first-guest');
  expect(broker.getBuilderToken('db')?.token).toBe('first-owner');
  expect(broker.isInvalidToken('db', 'declined')).toBe(true);
  expect(broker.getState('db')).toEqual({
    databaseId: 'db', realm: 'first', account: { userId: 'guest', email: '', expiresAt: FRESH }
  });
});

test('both snapshot kinds preserve their realm even when restored from another realm', () => {
  let realm = 'first';
  const options = { realm: () => realm, builderUserId: () => 'owner', now: () => NOW };
  const broker = createDataTokenBroker(options);
  broker.adoptToken('db', input('owner', 'first-token'));
  realm = 'second';
  broker.adoptToken('db', input('owner', 'second-token'));
  expect(broker.exportState().map((snapshot) => snapshot.realm)).toEqual(['first', 'second']);
  expect(broker.exportBuilders().map((snapshot) => snapshot.realm)).toEqual(['first', 'second']);
  const restored = createDataTokenBroker(options);
  const change = jest.fn();
  restored.onChange(change);
  for (const { databaseId, account, realm: savedRealm } of broker.exportState()) {
    restored.restoreState(databaseId, account, savedRealm);
  }
  for (const { databaseId, account, realm: savedRealm } of broker.exportBuilders()) {
    restored.restoreBuilder(databaseId, account, savedRealm);
  }
  expect(change).toHaveBeenCalledWith({ databaseId: 'db', realm: 'first', origin: 'restore' });
  expect(restored.getActiveToken('db')?.token).toBe('second-token');
  expect(restored.getBuilderToken('db')?.token).toBe('second-token');
  realm = 'first';
  expect(restored.getActiveToken('db')?.token).toBe('first-token');
  expect(restored.getBuilderToken('db')?.token).toBe('first-token');
});

test('unscoped snapshots restore to the default realm even when a named realm is active', () => {
  let realm: string | undefined;
  const options = { realm: () => realm, builderUserId: () => 'owner', now: () => NOW };
  const broker = createDataTokenBroker(options);
  broker.adoptToken('db', input('owner', 'default-token'));
  realm = 'named';
  broker.adoptToken('db', input('owner', 'named-token'));
  const restored = createDataTokenBroker(options);

  const [defaultAccount, namedAccount] = broker.exportState();
  const [defaultBuilder, namedBuilder] = broker.exportBuilders();
  expect(defaultAccount.realm).toBeUndefined();
  expect(defaultBuilder.realm).toBeUndefined();
  restored.restoreState(defaultAccount.databaseId, defaultAccount.account, defaultAccount.realm);
  restored.restoreBuilder(defaultBuilder.databaseId, defaultBuilder.account, defaultBuilder.realm);
  expect(restored.getActiveToken('db')).toBeNull();
  expect(restored.getBuilderToken('db')).toBeNull();
  restored.restoreState(namedAccount.databaseId, namedAccount.account, namedAccount.realm);
  restored.restoreBuilder(namedBuilder.databaseId, namedBuilder.account, namedBuilder.realm);
  expect(restored.getActiveToken('db')?.token).toBe('named-token');
  expect(restored.getBuilderToken('db')?.token).toBe('named-token');

  realm = undefined;
  expect(restored.getActiveToken('db')?.token).toBe('default-token');
  expect(restored.getBuilderToken('db')?.token).toBe('default-token');
});

test('observation exposes only metadata and subscriptions can be removed', () => {
  const broker = createDataTokenBroker({ realm: () => 'realm' });
  const changes: DataAuthChange[] = [];
  const unsubscribe = broker.onChange((change) => changes.push(change));
  broker.adoptToken('db', { ...input('guest', 'token'), requestOrigin: 'https://example.test' });
  broker.setEmail('db', 'another-user', 'wrong@example.test');
  broker.setEmail('db', 'guest', 'guest@example.test');
  expect(broker.getState('db')).toEqual({
    databaseId: 'db',
    realm: 'realm',
    account: { userId: 'guest', email: 'guest@example.test', expiresAt: FRESH }
  });
  unsubscribe();
  broker.invalidateToken('db', 'token');
  expect(changes).toEqual([
    { databaseId: 'db', realm: 'realm', origin: 'sign-in' },
    { databaseId: 'db', realm: 'realm', origin: 'email-resolved' }
  ]);
});

test('the db-tools adapter exposes the active bearer and delegates token rejection', () => {
  const { broker } = setup();
  const change = jest.fn();
  broker.onChange(change);
  const adapter = toDbToolsDataAuthBroker(broker);
  expect(adapter.getActiveToken('db')).toBeNull();
  const token = {
    token: 'token', userId: 'guest', email: 'guest@example.test', expiresAt: FRESH, origin: 'https://example.test'
  };
  adapter.adoptToken('db', token);
  expect(adapter.getActiveToken('db')).toEqual(token);
  expect(change).toHaveBeenCalledWith({ databaseId: 'db', origin: 'harvest' });
  broker.invalidateToken('db', token.token);
  expect(adapter.isInvalidToken('db', token.token)).toBe(true);
  adapter.adoptToken('db', token);
  expect(adapter.getActiveToken('db')).toBeNull();
});

test('the adapter ignores bearers without a user ID and uses the fallback request origin when needed', () => {
  const { broker } = setup();
  const requestOrigin = jest.fn(() => 'https://fallback.example.test');
  const change = jest.fn();
  broker.onChange(change);
  const adapter = toDbToolsDataAuthBroker(broker, { requestOrigin, origin: 'restore' });
  adapter.adoptToken('db', { token: 'anonymous', expiresAt: FRESH });
  expect(adapter.getActiveToken('db')).toBeNull();
  expect(requestOrigin).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  adapter.adoptToken('db', { token: 'signed-in', userId: 'guest', expiresAt: FRESH });
  expect(adapter.getActiveToken('db')).toEqual({
    token: 'signed-in', userId: 'guest', email: '', expiresAt: FRESH, origin: 'https://fallback.example.test'
  });
  expect(change).toHaveBeenCalledWith({ databaseId: 'db', origin: 'restore' });
  adapter.adoptToken('db', { token: 'another', userId: 'guest', expiresAt: FRESH, origin: 'https://supplied.example.test' });
  expect(adapter.getActiveToken('db')?.origin).toBe('https://supplied.example.test');
  expect(requestOrigin).toHaveBeenCalledTimes(1);
  adapter.adoptToken('db', { token: 'preview', userId: 'guest', expiresAt: FRESH, origin: 'harvest' });
  expect(adapter.getActiveToken('db')?.origin).toBe('https://fallback.example.test');
});

test.each(['http://localhost/graphql', 'https://auth.example.test/graphql'])('accepts an HTTP auth endpoint: %s', (url) => {
  expect(validAuthEndpoint(url)).toBe(url);
});

test.each([
  'javascript:alert(1)',
  'ftp://auth.example.test/graphql',
  'https://username@auth.example.test/graphql',
  'https://:password@auth.example.test/graphql',
  'https://auth.example.test/graphql#fragment',
  '/graphql',
  null,
  42
])('rejects an invalid auth endpoint: %s', (value) => {
  expect(validAuthEndpoint(value)).toBeUndefined();
});

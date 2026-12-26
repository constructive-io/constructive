import { createServer } from 'node:http';

import { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { checkContextName, ContextNameError, openStore, saveSession, stashBaseDir } from '../src/account-store';
import { signInTarget } from '../src/auth';
import {
  addBackend,
  BackendConfig,
  backendFromEndpoints,
  ContextInUseError,
  contextNameFor,
  listBackends,
  readBackend,
  removeBackend,
  selectBackend
} from '../src/backend-store';
import { browserSignIn } from '../src/browser-auth';
import { resolveSession, sessionProblem } from '../src/session';
import { sessionToolsHost } from '../src/tools-host';

const LOCAL = backendFromEndpoints({ api: 'http://api.localhost/graphql', auth: 'http://auth.localhost/graphql', modules: 'http://modules.localhost/graphql', agent: 'http://agent.localhost/graphql', compute: 'http://compute.localhost/graphql' });
const REMOTE = backendFromEndpoints({ api: 'https://api.example.com/graphql', auth: 'https://auth.example.com/graphql', modules: 'https://modules.example.com/graphql', agent: 'https://agent.example.com/graphql', compute: 'https://compute.example.com/graphql' });
const OTHER = 'https://api.other-backend.example/graphql';
const endpointEnv = (backend: BackendConfig) => ({
  CONSTRUCTIVE_API_ENDPOINT: backend.apiEndpoint,
  CONSTRUCTIVE_AUTH_ENDPOINT: backend.authEndpoint,
  CONSTRUCTIVE_MODULES_ENDPOINT: backend.modulesEndpoint,
  CONSTRUCTIVE_AGENT_ENDPOINT: backend.agentEndpoint,
  CONSTRUCTIVE_COMPUTE_ENDPOINT: backend.computeEndpoint
});
const OTHER_ENV = endpointEnv(backendFromEndpoints({ api: OTHER, auth: OTHER, modules: OTHER, agent: OTHER, compute: OTHER }));

let home: string;
let store: ConfigStore;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-resolve-'));
  store = openStore(home);
});

afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

const stored = {
  userId: 'stored-user',
  email: 'dev@example.com',
  accessToken: 'stored-token',
  apiKey: 'stored-key',
  keyId: 'stored-key-id',
  signedInAt: 1
};

function signInStored(config: BackendConfig = REMOTE): string {
  const { name } = addBackend(store, config);
  selectBackend(store, name);
  saveSession(store, { ...stored, issuedFor: config });
  return name;
}

describe('the store an injected environment names', () => {
  it('is opened, and not the one CONSTRUCTIVE_STASH_DIR names in process.env', () => {
    signInStored();
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'session-home-'));
    const saved = { stash: process.env.CONSTRUCTIVE_STASH_DIR, home: process.env.HOME };
    // The signed-in store is the ambient one; HOME is an empty directory, so the real store is never read.
    process.env.CONSTRUCTIVE_STASH_DIR = home;
    process.env.HOME = empty;
    try {
      expect(resolveSession({ env: {} }).kind).toBe('no-backend');
    } finally {
      if (saved.stash === undefined) delete process.env.CONSTRUCTIVE_STASH_DIR;
      else process.env.CONSTRUCTIVE_STASH_DIR = saved.stash;
      if (saved.home === undefined) delete process.env.HOME;
      else process.env.HOME = saved.home;
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});

const resolve = (env: NodeJS.ProcessEnv = {}, context?: string) => resolveSession({ env, store, context });

describe('backendFromEndpoints', () => {
  it('does not fill in the missing planes of an API host', () => {
    expect(() => backendFromEndpoints({ api: 'https://api.example.com/graphql' })).toThrow(expect.objectContaining({ reason: 'missing-endpoint', plane: 'auth' }));
  });

  it.each([
    ['https://example.com/graphql', 'missing-endpoint'],
    ['https://constructive.example.com/graphql', 'missing-endpoint'],
    ['https://api-demo.example.com/graphql', 'missing-endpoint'],
    ['http://localhost:3000/graphql', 'missing-endpoint'],
    ['https://api/graphql', 'missing-endpoint'],
    ['https://[::1]:3000/graphql', 'missing-endpoint'],
    ['http://127.0.0.1:3000/graphql', 'missing-endpoint'],
    ['https://user:pw@api.example.com/graphql', 'userinfo'],
    ['ftp://api.example.com/x', 'scheme'],
    ['http://api.example.com/graphql', 'insecure'],
    ['api.example.com/graphql', 'not-a-url'],
    ['', 'not-a-url']
  ])('refuses %s (%s) and says how to give every plane', (api, reason) => {
    let error: any;
    try {
      backendFromEndpoints({ api });
    } catch (caught) {
      error = caught;
    }
    expect(error?.reason).toBe(reason);
    expect(error.message).not.toContain('pw@');
    if (reason === 'missing-endpoint') expect(error.message).toContain('exact URL');
  });

  it('takes every plane explicitly when the api host cannot derive them', () => {
    const ep = 'http://127.0.0.1:3000/graphql';
    expect(backendFromEndpoints({ api: ep, auth: ep, modules: ep, agent: ep, compute: ep })).toEqual({
      apiEndpoint: ep, authEndpoint: ep, modulesEndpoint: ep, agentEndpoint: ep, computeEndpoint: ep
    });
    expect(() => backendFromEndpoints({ api: ep, auth: 'https://user:pw@auth.example.com/graphql', modules: ep, agent: ep, compute: ep }))
      .toThrow(expect.objectContaining({ reason: 'userinfo' }));
    expect(() => backendFromEndpoints({ api: ep, auth: 'http://auth.example.com/graphql', modules: ep, agent: ep, compute: ep }))
      .toThrow(expect.objectContaining({ reason: 'insecure', plane: 'auth' }));
  });
});

describe('resolveSession from the store', () => {
  it('is no-backend when none is chosen or the named context is unknown', () => {
    expect(resolve()).toEqual({ kind: 'no-backend', context: null });
    signInStored();
    expect(resolve({}, 'nowhere.test')).toEqual({ kind: 'no-backend', context: 'nowhere.test' });
  });

  it('is no-backend when the active context has a name this package does not take, such as one another tool stored', () => {
    store.createContext('My Backend', { endpoint: 'https://api.example.com/graphql', targets: {} });
    store.setCurrentContext('My Backend');
    expect(resolve()).toEqual({ kind: 'no-backend', context: null });
  });

  it('is invalid-backend for a stored context with an endpoint that fails the check, and sends it nothing', () => {
    const https = (plane: string) => ({ endpoint: `https://${plane}.example.com/graphql` });
    store.createContext('lan', { endpoint: 'https://api.example.com/graphql', targets: { api: https('api'), auth: { endpoint: 'http://auth.example.com/graphql' }, modules: https('modules'), agent: https('agent'), compute: https('compute') } });
    store.setCurrentContext('lan');
    const session = resolve();
    expect(session).toMatchObject({ kind: 'invalid-backend', context: 'lan', plane: 'auth', problem: expect.stringContaining('plain http') });
    expect(sessionProblem(session)).toContain('nothing is sent to it');
  });

  it('pairs the stored session with the endpoints of its own context', () => {
    signInStored();
    expect(resolve()).toMatchObject({
      kind: 'signed-in',
      source: 'store',
      context: 'api.example.com',
      backend: REMOTE,
      account: { userId: 'stored-user', accessToken: 'stored-token', key: { kind: 'active', apiKey: 'stored-key', keyId: 'stored-key-id' } }
    });
  });

  it('reads the context it is given, not the active one', () => {
    signInStored();
    selectBackend(store, addBackend(store, LOCAL).name);
    expect(resolve()).toMatchObject({ kind: 'signed-out', context: 'api.localhost' });
    expect(resolve({}, 'api.example.com')).toMatchObject({ kind: 'signed-in', context: 'api.example.com', backend: REMOTE });
  });

  it('is signed-out for a complete context with no session', () => {
    selectBackend(store, addBackend(store, LOCAL).name);
    expect(resolve()).toEqual({ kind: 'signed-out', source: 'store', context: 'api.localhost', backend: LOCAL });
  });

  it('names the missing planes of a context another app wrote, and never fills them in', () => {
    signInStored(LOCAL);
    const four = LOCAL;
    store.createContext('localnet', {
      endpoint: four.apiEndpoint,
      targets: { api: { endpoint: four.apiEndpoint }, auth: { endpoint: four.authEndpoint }, modules: { endpoint: four.modulesEndpoint }, agent: { endpoint: four.agentEndpoint } }
    });
    store.setCurrentContext('localnet');
    saveSession(store, stored);

    expect(resolve()).toEqual({ kind: 'incomplete-backend', context: 'localnet', missing: ['compute'], apiEndpoint: LOCAL.apiEndpoint });
    expect(listBackends(store)).toContainEqual({ name: 'localnet', current: true, status: 'incomplete', missing: ['compute'], apiEndpoint: LOCAL.apiEndpoint });
  });
});

describe('resolveSession with environment overrides', () => {
  it('never sends the stored token to a backend that CONSTRUCTIVE_API_ENDPOINT names', () => {
    signInStored();
    expect(resolve(OTHER_ENV)).toEqual({
      kind: 'signed-out',
      source: 'env',
      context: null,
      backend: backendFromEndpoints({ api: OTHER, auth: OTHER, modules: OTHER, agent: OTHER, compute: OTHER })
    });
    expect(resolve({ ...endpointEnv(REMOTE), CONSTRUCTIVE_MODULES_ENDPOINT: 'https://modules.other.example/graphql' }))
      .toMatchObject({ kind: 'signed-out', source: 'env' });
  });

  it('tells a plain http endpoint variable to use https', () => {
    expect(resolve({ CONSTRUCTIVE_API_ENDPOINT: REMOTE.apiEndpoint, CONSTRUCTIVE_AUTH_ENDPOINT: 'http://auth.example.com/graphql' })).toMatchObject({
      kind: 'invalid-override',
      variable: 'CONSTRUCTIVE_AUTH_ENDPOINT',
      fix: 'Set CONSTRUCTIVE_AUTH_ENDPOINT to its https URL, or unset it; plain http is accepted only for this machine.'
    });
  });

  it('keeps the stored session when the override names the backend of its context', () => {
    signInStored();
    expect(resolve(endpointEnv(REMOTE))).toMatchObject({ kind: 'signed-in', source: 'store', context: 'api.example.com' });
  });

  it.each([undefined, 'https://stored.example.com'])('uses the environment site origin on a matching backend with stored origin %s', (siteOrigin) => {
    signInStored({ ...REMOTE, siteOrigin });
    expect(resolve({ ...endpointEnv(REMOTE), CONSTRUCTIVE_SITE_ORIGIN: 'https://sign-in.example.com/' })).toMatchObject({
      kind: 'signed-in',
      source: 'store',
      context: 'api.example.com',
      backend: { ...REMOTE, ...(siteOrigin ? { siteOrigin } : {}) },
      siteOriginOverride: 'https://sign-in.example.com',
      account: { accessToken: stored.accessToken }
    });
    const withoutOverride = resolve(endpointEnv(REMOTE));
    expect(withoutOverride).toMatchObject({ kind: 'signed-in', backend: { ...REMOTE, ...(siteOrigin ? { siteOrigin } : {}) } });
    if (withoutOverride.kind === 'signed-in') expect(withoutOverride.backend.siteOrigin).toBe(siteOrigin);
  });

  it('uses the environment origin for browser login without persisting it to the context or session', async () => {
    const replies: Record<string, unknown> = {
      signInOptions: {
        allowIdentitySignIn: true,
        identityProviders: [{ slug: 'google', kind: 'oidc', display_name: 'Google' }],
        nativeSignUpHandoff: true
      },
      exchangeNativeHandoff: { result: { userId: 'u1', accessToken: 'handoff-token' } },
      emails: { nodes: [] },
      createApiKey: { result: { apiKey: 'key', keyId: 'key-id', expiresAt: '2099-01-01T00:00:00Z' } },
      signOut: { clientMutationId: null }
    };
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const operation = Object.keys(replies).find((key) => JSON.parse(body).query.includes(key));
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: operation ? { [operation]: replies[operation] } : {} }));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
      const endpoint = 'http://127.0.0.1:' + address.port + '/auth';
      const backend = backendFromEndpoints({
        api: endpoint, auth: endpoint, modules: endpoint, agent: endpoint, compute: endpoint,
        siteOrigin: 'https://stored.example.com'
      });
      selectBackend(store, addBackend(store, backend, 'test').name);
      const env = { ...endpointEnv(backend), CONSTRUCTIVE_SITE_ORIGIN: 'https://sign-in.example.com/' };
      const target = signInTarget({ store, env, api: endpoint });
      let openedOrigin: string | undefined;
      await browserSignIn({
        store, backend: target.backend, context: target.context ?? undefined, siteOrigin: target.siteOriginOverride,
        openBrowser: async (startUrl) => {
          const start = new URL(startUrl);
          openedOrigin = start.origin;
          const callback = new URL(start.searchParams.get('native_redirect_uri')!);
          callback.searchParams.set('code', 'one-time-code');
          return (await fetch(callback)).ok;
        }
      });
      expect(openedOrigin).toBe('https://sign-in.example.com');
      expect(readBackend(store, 'test')).toMatchObject({ backend: { siteOrigin: 'https://stored.example.com' } });
      expect(store.getCredentials('test')).toMatchObject({ issuedFor: { siteOrigin: 'https://stored.example.com' } });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it('uses a complete credential override with the backend it names', () => {
    signInStored();
    const env = { CONSTRUCTIVE_USER_ID: 'env-user', CONSTRUCTIVE_ACCESS_TOKEN: 'env-token', ...OTHER_ENV };
    expect(resolve(env)).toMatchObject({
      kind: 'signed-in',
      source: 'env',
      context: null,
      backend: { apiEndpoint: OTHER },
      account: { userId: 'env-user', accessToken: 'env-token', key: { kind: 'none' } }
    });
  });

  it.each([
    [{ CONSTRUCTIVE_API_KEY: 'k' }, 'CONSTRUCTIVE_USER_ID'],
    [{ CONSTRUCTIVE_ACCESS_TOKEN: 't' }, 'CONSTRUCTIVE_USER_ID'],
    [{ CONSTRUCTIVE_USER_ID: 'u' }, 'CONSTRUCTIVE_ACCESS_TOKEN'],
    [{ CONSTRUCTIVE_USER_ID: 'u', CONSTRUCTIVE_ACCESS_TOKEN: 't' }, 'CONSTRUCTIVE_API_ENDPOINT'],
    [{ CONSTRUCTIVE_MODULES_ENDPOINT: 'https://modules.example.com/graphql' }, 'CONSTRUCTIVE_API_ENDPOINT'],
    [{ CONSTRUCTIVE_API_ENDPOINT: 'https://example.com/graphql' }, 'CONSTRUCTIVE_AUTH_ENDPOINT'],
    [{ CONSTRUCTIVE_API_ENDPOINT: '' }, 'CONSTRUCTIVE_API_ENDPOINT'],
    [{ CONSTRUCTIVE_STASH_DIR: '' }, 'CONSTRUCTIVE_STASH_DIR']
  ])('makes the incomplete or wrong override %j invalid-override, naming %s', (env: NodeJS.ProcessEnv, variable) => {
    signInStored();
    const session = resolveSession({ env, ...(env.CONSTRUCTIVE_STASH_DIR === undefined ? { store } : {}) });
    expect(session).toMatchObject({ kind: 'invalid-override', variable });
    if (session.kind === 'invalid-override') expect(session.fix).toBeTruthy();
  });

  it('takes every plane from the environment for a host that cannot derive them', () => {
    const ep = 'http://127.0.0.1:3000/graphql';
    const env = {
      CONSTRUCTIVE_API_ENDPOINT: ep,
      CONSTRUCTIVE_AUTH_ENDPOINT: ep,
      CONSTRUCTIVE_MODULES_ENDPOINT: ep,
      CONSTRUCTIVE_AGENT_ENDPOINT: ep,
      CONSTRUCTIVE_COMPUTE_ENDPOINT: ep
    };
    expect(resolve(env)).toMatchObject({ kind: 'signed-out', source: 'env', backend: { authEndpoint: ep, computeEndpoint: ep } });
  });
});

describe('the stash directory', () => {
  it('refuses an empty CONSTRUCTIVE_STASH_DIR instead of opening the real store', () => {
    expect(() => stashBaseDir({ CONSTRUCTIVE_STASH_DIR: '' })).toThrow('CONSTRUCTIVE_STASH_DIR');
    expect(stashBaseDir({})).toBeUndefined();
  });
});

describe('addBackend', () => {
  it('keeps the session of a context when the endpoints are equal, and refuses to replace them while it is filed there', () => {
    // Same context name as REMOTE, other endpoints: the auth plane is elsewhere.
    const stored = backendFromEndpoints({ api: 'https://api.example.com/graphql', auth: 'https://identity.example.net/graphql', modules: 'https://modules.example.com/graphql', agent: 'https://agent.example.com/graphql', compute: 'https://compute.example.com/graphql' });
    signInStored(stored);
    expect(addBackend(store, stored)).toEqual({ name: 'api.example.com' });
    expect(() => addBackend(store, REMOTE)).toThrow(ContextInUseError);
    expect(store.getCredentials('api.example.com')).not.toBeNull();
  });
});

describe('sessionToolsHost', () => {
  const read = (get: () => unknown): unknown => {
    try {
      return get();
    } catch (err) {
      return { threw: (err as Error).message };
    }
  };

  const desktopContext = () => {
    store.createContext('localnet', {
      endpoint: LOCAL.apiEndpoint,
      targets: { api: { endpoint: LOCAL.apiEndpoint }, auth: { endpoint: LOCAL.authEndpoint }, modules: { endpoint: LOCAL.modulesEndpoint }, agent: { endpoint: LOCAL.agentEndpoint } }
    });
    store.setCurrentContext('localnet');
    saveSession(store, stored);
  };

  const hostConfig = (backend: BackendConfig) => ({
    apiEndpoint: backend.apiEndpoint, authEndpoint: backend.authEndpoint, modulesEndpoint: backend.modulesEndpoint, agentEndpoint: backend.agentEndpoint, computeEndpoint: backend.computeEndpoint
  });

  it.each<[string, () => NodeJS.ProcessEnv, unknown, unknown]>([
    ['no-backend', () => ({}), null, undefined],
    ['signed-out (store)', () => (selectBackend(store, addBackend(store, LOCAL).name), {}), null, hostConfig(LOCAL)],
    ['signed-out (env backend)', () => (signInStored(), OTHER_ENV), null, hostConfig(backendFromEndpoints({ api: OTHER, auth: OTHER, modules: OTHER, agent: OTHER, compute: OTHER }))],
    ['signed-in', () => (signInStored(), {}), { userId: 'stored-user', email: 'dev@example.com', accessToken: 'stored-token', apiKey: 'stored-key', backend: hostConfig(REMOTE) }, hostConfig(REMOTE)],
    [
      'signed-in (environment, no email)',
      () => ({ CONSTRUCTIVE_USER_ID: 'env-user', CONSTRUCTIVE_ACCESS_TOKEN: 'env-token', ...OTHER_ENV }),
      { userId: 'env-user', accessToken: 'env-token', backend: hostConfig(backendFromEndpoints({ api: OTHER, auth: OTHER, modules: OTHER, agent: OTHER, compute: OTHER })) },
      hostConfig(backendFromEndpoints({ api: OTHER, auth: OTHER, modules: OTHER, agent: OTHER, compute: OTHER }))
    ],
    [
      'invalid-override (credential without an api endpoint)',
      () => ({ CONSTRUCTIVE_USER_ID: 'u', CONSTRUCTIVE_ACCESS_TOKEN: 'secret-token' }),
      { threw: expect.stringContaining('CONSTRUCTIVE_API_ENDPOINT') },
      { threw: expect.stringContaining('CONSTRUCTIVE_API_ENDPOINT') }
    ],
    [
      'invalid-override (plane variable alone)',
      () => ({ CONSTRUCTIVE_MODULES_ENDPOINT: 'https://modules.example.com/graphql' }),
      { threw: expect.stringContaining('Set CONSTRUCTIVE_API_ENDPOINT') },
      { threw: expect.stringContaining('Set CONSTRUCTIVE_API_ENDPOINT') }
    ],
    [
      'issuer-mismatch (a recorded foreign issuer)',
      () => (signInStored(), saveSession(store, { ...stored, issuedFor: backendFromEndpoints({ api: 'http://api.a.localhost/graphql', auth: 'http://api.a.localhost/graphql', modules: 'http://api.a.localhost/graphql', agent: 'http://api.a.localhost/graphql', compute: 'http://api.a.localhost/graphql' }) }), {}),
      { threw: expect.stringMatching(/"api\.example\.com" was issued for another backend: the api endpoint is https:\/\/api\.example\.com\/graphql, but the session was issued for http:\/\/api\.a\.localhost\/graphql.*sign-in replaces it/) },
      hostConfig(REMOTE)
    ],
    [
      'issuer-mismatch (no issuer recorded)',
      () => (signInStored(), saveSession(store, stored), {}),
      { threw: expect.stringMatching(/"api\.example\.com" does not record the backend it was issued for.*sign-in replaces it/) },
      hostConfig(REMOTE)
    ],
    [
      'incomplete-backend',
      () => (desktopContext(), {}),
      { threw: expect.stringMatching(/"localnet" lacks the compute endpoint.*Run `agent login`/) },
      { threw: expect.stringMatching(/"localnet" lacks the compute endpoint.*Run `agent login`/) }
    ]
  ])('%s: gives the account and the backend, nothing, or the cause as a throw', (_kind, setup, account, backend) => {
    const env = { ...setup(), CONSTRUCTIVE_STASH_DIR: home };
    const host = sessionToolsHost({ signInHint: 'Sign in.', repairHint: 'Run `agent login` to store a complete backend.', env });
    expect(read(() => host.account())).toEqual(account);
    expect(read(() => host.backendConfig())).toEqual(backend);
    expect(JSON.stringify(read(() => host.account()))).not.toContain('secret-token');
  });

  it('throws a store that cannot be read, with its own message', () => {
    fs.mkdirSync(path.join(home, '.constructive', 'config'), { recursive: true });
    fs.writeFileSync(path.join(home, '.constructive', 'config', 'settings.json'), '{ not json');
    const host = sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: home } });
    expect(() => host.account()).toThrow();
    expect(() => host.backendConfig()).toThrow();
  });

  it('throws an empty CONSTRUCTIVE_STASH_DIR as the cause', () => {
    const host = sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: '' } });
    expect(() => host.account()).toThrow('CONSTRUCTIVE_STASH_DIR is set but empty');
  });

  it('gives the account and the endpoints of one resolution', () => {
    signInStored();
    const host = sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: home } });
    expect(host.account()).toEqual({ userId: 'stored-user', email: 'dev@example.com', accessToken: 'stored-token', apiKey: 'stored-key', backend: host.backendConfig() });
    expect(host.backendConfig()).toEqual({
      apiEndpoint: REMOTE.apiEndpoint, authEndpoint: REMOTE.authEndpoint, modulesEndpoint: REMOTE.modulesEndpoint, agentEndpoint: REMOTE.agentEndpoint, computeEndpoint: REMOTE.computeEndpoint
    });

    const elsewhere = sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: home, ...OTHER_ENV } });
    expect(elsewhere.account()).toBeNull();
    expect(elsewhere.backendConfig()).toMatchObject({ apiEndpoint: OTHER });
  });
});

describe('context names', () => {
  const configDir = () => path.join(home, '.constructive', 'config');
  const snapshot = () => {
    const files = fs.readdirSync(home, { recursive: true }) as string[];
    return Object.fromEntries(files.map((f) => path.join(home, f)).filter((f) => fs.statSync(f).isFile()).map((f) => [f, fs.readFileSync(f, 'utf8')]));
  };

  it.each(['../settings', '../credentials', '../../../victim', 'a/b', 'a\\b', '', '.hidden', '-flag', 'a..b', 'x'.repeat(101), 'naïve', 'a b'])(
    'refuses %j in every function that takes a name, before any file operation',
    (bad) => {
      signInStored();
      fs.writeFileSync(path.join(home, 'victim.json'), '{"keep":true}');
      const before = snapshot();
      const calls: Array<[string, () => unknown]> = [
        ['addBackend', () => addBackend(store, REMOTE, bad)],
        ['selectBackend', () => selectBackend(store, bad)],
        ['removeBackend', () => removeBackend(store, bad)],
        ['readBackend', () => readBackend(store, bad)],
        ['saveSession', () => saveSession(store, stored, bad)],
        ['resolveSession', () => resolveSession({ store, env: {}, context: bad })]
      ];
      for (const [name, call] of calls) {
        let error: unknown;
        try {
          call();
        } catch (caught) {
          error = caught;
        }
        expect([name, error]).toEqual([name, expect.any(ContextNameError)]);
        expect((error as Error).message).toContain('letters, digits');
      }
      expect(snapshot()).toEqual(before);
      expect(fs.existsSync(path.join(configDir(), 'credentials.json'))).toBe(true);
    }
  );

  it.each([
    ['http://api.localhost/graphql', 'api.localhost'],
    ['https://api.launchql.dev/graphql', 'api.launchql.dev'],
    ['http://api.localhost:3000/graphql', 'api.localhost-3000'],
    ['https://api.example.com/graphql', 'api.example.com'],
  ])('names the backend grid of %s %s', (api, expected) => {
    expect(contextNameFor(backendFromEndpoints({ api: api, auth: api, modules: api, agent: api, compute: api }))).toBe(expected);
  });

  it.each([
    'https://api.example.com/graphql',
    'http://api.localhost:3000/graphql',
    'http://127.0.0.1:3000/graphql',
    'https://[::1]:8443/graphql',
    'https://api.xn--bcher-kva.example/graphql',
    'http://localhost/graphql',
    `https://api.${'a'.repeat(60)}.${'b'.repeat(60)}.example/graphql`
  ])('names the backend of %s with a name that passes the check', (api) => {
    const ep = api;
    const name = contextNameFor(backendFromEndpoints({ api, auth: ep, modules: ep, agent: ep, compute: ep }));
    expect(checkContextName(name)).toBe(name);
  });
});

describe('the issuer of a stored session', () => {
  const A = backendFromEndpoints({ api: 'http://api.a.localhost/graphql', auth: 'http://api.a.localhost/graphql', modules: 'http://api.a.localhost/graphql', agent: 'http://api.a.localhost/graphql', compute: 'http://api.a.localhost/graphql' });
  const B = backendFromEndpoints({ api: 'http://api.b.localhost/graphql', auth: 'http://api.b.localhost/graphql', modules: 'http://api.b.localhost/graphql', agent: 'http://api.b.localhost/graphql', compute: 'http://api.b.localhost/graphql' });

  it('uses a stored session only when it was issued for the backend of its context', () => {
    signInStored(B);
    expect(resolve()).toMatchObject({ kind: 'signed-in', context: 'api.b.localhost' });

    saveSession(store, { ...stored, issuedFor: A });
    expect(resolve()).toEqual({ kind: 'issuer-mismatch', source: 'store', context: 'api.b.localhost', backend: B, issuedFor: A, differs: ['api', 'auth', 'modules', 'agent', 'compute'] });

    saveSession(store, stored);
    expect(resolve()).toEqual({ kind: 'issuer-mismatch', source: 'store', context: 'api.b.localhost', backend: B, issuedFor: null, differs: [] });
    const host = sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: home } });
    expect(() => host.account()).toThrow('does not record the backend it was issued for');
    expect(host.backendConfig()).toMatchObject({ apiEndpoint: B.apiEndpoint });
  });

  it('refuses the suggested repair of a context another app wrote while a session issued elsewhere is filed there', () => {
    store.createContext('custom', {
      endpoint: B.apiEndpoint,
      targets: { api: { endpoint: B.apiEndpoint }, auth: { endpoint: B.authEndpoint }, modules: { endpoint: B.modulesEndpoint }, agent: { endpoint: B.agentEndpoint } }
    });
    store.setCurrentContext('custom');
    saveSession(store, { ...stored, issuedFor: A });
    expect(resolve()).toMatchObject({ kind: 'incomplete-backend', context: 'custom', missing: ['compute'] });

    expect(() => addBackend(store, B, 'custom')).toThrow('Sign out of "custom" first');
    expect(resolve()).toMatchObject({ kind: 'incomplete-backend', context: 'custom', missing: ['compute'] });
  });

  it('keeps a session through the repair when it was issued for exactly the new backend', () => {
    store.createContext('custom', { endpoint: B.apiEndpoint, targets: { api: { endpoint: B.apiEndpoint }, auth: { endpoint: B.authEndpoint } } });
    store.setCurrentContext('custom');
    saveSession(store, { ...stored, issuedFor: B });
    expect(addBackend(store, B, 'custom')).toEqual({ name: 'custom' });
    expect(resolve()).toMatchObject({ kind: 'signed-in', context: 'custom' });
  });
});

describe('a named context and the environment', () => {
  it.each<[string, NodeJS.ProcessEnv, string]>([
    ['a credential', { CONSTRUCTIVE_USER_ID: 'env-user', CONSTRUCTIVE_ACCESS_TOKEN: 'env-token', ...OTHER_ENV }, 'CONSTRUCTIVE_USER_ID'],
    ['an endpoint for another backend', OTHER_ENV, 'CONSTRUCTIVE_API_ENDPOINT']
  ])('is a conflict when %s in the environment would decide the session', (_name, env, variable) => {
    signInStored();
    selectBackend(store, addBackend(store, LOCAL).name);
    const session = resolve(env, 'api.example.com');
    expect(session).toMatchObject({ kind: 'conflict', context: 'api.example.com', variable });
    if (session.kind === 'conflict') {
      expect(session.problem).toContain('"api.example.com"');
      expect(session.fix).toContain(variable);
    }
    expect(resolve(env)).toMatchObject({ source: 'env' });
  });

  it('is no conflict when the environment names the backend of the named context', () => {
    signInStored();
    expect(resolve(endpointEnv(REMOTE), 'api.example.com')).toMatchObject({ kind: 'signed-in', source: 'store', context: 'api.example.com' });
  });
});

describe('a stored session is bound to the whole backend it was issued for', () => {
  const EVIL = 'http://api.evil.localhost/graphql';
  const rewrite = (name: string, change: (targets: Record<string, { endpoint: string }>) => void) => {
    const file = path.join(home, '.constructive', 'config', 'contexts', `${name}.json`);
    const ctx = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(ctx.targets);
    fs.writeFileSync(file, JSON.stringify(ctx));
  };

  it.each<[string, (t: Record<string, { endpoint: string }>) => void, string[]]>([
    ['the api plane names another host, the auth plane unchanged', (t) => (t.api.endpoint = EVIL), ['api']],
    ['the modules plane names another host', (t) => (t.modules.endpoint = EVIL.replace('api.', 'modules.')), ['modules']],
    ['the auth plane has a trailing slash', (t) => (t.auth.endpoint += '/'), ['auth']],
    ['two planes change', (t) => ((t.agent.endpoint = EVIL), (t.compute.endpoint = EVIL)), ['agent', 'compute']]
  ])('does not use the session when %s, and says which plane differs', (_name, change, differs) => {
    const name = signInStored();
    rewrite(name, change);
    const session = resolve();
    expect(session).toMatchObject({ kind: 'issuer-mismatch', context: name, issuedFor: REMOTE, differs });
    const host = sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: home } });
    expect(() => host.account()).toThrow(`${differs[0]} endpoint`);
  });

  it('treats a session that records only the auth endpoint as unproven, and never uses it', () => {
    const name = signInStored();
    store.setCredentials(name, { token: 'stored-token', userId: 'stored-user', email: 'e', apiKey: 'stored-key', keyId: 'k', signedInAt: 1, authEndpoint: REMOTE.authEndpoint } as never);
    expect(resolve()).toMatchObject({ kind: 'issuer-mismatch', issuedFor: null, differs: [] });
  });

  it('still writes the auth endpoint where Desktop reads it', () => {
    const name = signInStored();
    expect(store.getCredentials(name)).toMatchObject({ authEndpoint: REMOTE.authEndpoint, issuedFor: REMOTE });
  });
});

describe('stored context names', () => {
  it('lists a stored context whose name is not valid as unusable, and keeps listing the others', () => {
    signInStored();
    const dir = path.join(home, '.constructive', 'config', 'contexts');
    fs.writeFileSync(path.join(dir, 'odd.json'), JSON.stringify({ name: '../credentials', endpoint: LOCAL.apiEndpoint, targets: {} }));
    const rows = listBackends(store);
    expect(rows).toContainEqual(expect.objectContaining({ name: 'api.example.com', status: 'complete' }));
    expect(rows).toContainEqual({ name: '../credentials', current: false, status: 'invalid-name', reason: expect.stringContaining('not a valid context name') });
  });

  it.each(['PROD', 'Prod', 'example.COM'])('refuses the upper-case name %s, so it can never reach the lower-case file on a case-insensitive disk', (name) => {
    selectBackend(store, addBackend(store, REMOTE, 'prod').name);
    saveSession(store, { ...stored, issuedFor: REMOTE }, 'prod');
    expect(() => removeBackend(store, name)).toThrow(ContextNameError);
    expect(() => readBackend(store, name)).toThrow(ContextNameError);
    expect(() => addBackend(store, REMOTE, name)).toThrow(ContextNameError);
    expect(store.loadContext('prod')).not.toBeNull();
    expect(store.getCredentials('prod')).not.toBeNull();
  });
});

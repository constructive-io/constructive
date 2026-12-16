import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { openStore, saveSession } from '../src/account-store';
import {
  addBackend,
  backendFromEndpoints,
  checkedEndpoint,
  contextNameFor,
  EndpointError,
  hostedPagesOrigin,
  listBackends,
  listEnvironmentProfiles,
  normalizeBackendTarget,
  readBackend,
  resolveEnvironmentTarget,
  selectBackend
} from '../src/backend-store';
import { resolveSession } from '../src/session';

describe('environment target resolution', () => {
  let home: string;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-env-target-'));
  });

  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('normalizes domains, app URLs, API URLs, and localnet into full 5-plane backends', () => {
    expect(normalizeBackendTarget('localnet')?.apiEndpoint).toBe('http://api.localhost/graphql');
    expect(normalizeBackendTarget('example.com')).toEqual(
      backendFromEndpoints({ api: 'https://api.example.com/graphql' })
    );
    expect(normalizeBackendTarget('example.com/')?.apiEndpoint).toBe('https://api.example.com/graphql');
    expect(normalizeBackendTarget('api.example.com')?.apiEndpoint).toBe('https://api.example.com/graphql');
    expect(normalizeBackendTarget('app.example.com')?.apiEndpoint).toBe('https://api.example.com/graphql');
    expect(normalizeBackendTarget('https://app.example.com/signup?next=/')?.apiEndpoint).toBe(
      'https://api.example.com/graphql'
    );
    expect(normalizeBackendTarget('https://example.com')?.apiEndpoint).toBe('https://api.example.com/graphql');
    expect(normalizeBackendTarget('https://api.example.com/graphql')?.apiEndpoint).toBe(
      'https://api.example.com/graphql'
    );
  });

  it('returns null for plain names and throws EndpointError for blank, insecure, or malformed targets', () => {
    expect(normalizeBackendTarget('staging')).toBeNull();
    expect(normalizeBackendTarget('nonexistent')).toBeNull();
    expect(() => normalizeBackendTarget('')).toThrow(EndpointError);
    expect(() => normalizeBackendTarget('   ')).toThrow(EndpointError);
    expect(() => normalizeBackendTarget('http://api.example.com/graphql')).toThrow(EndpointError);
    expect(() => normalizeBackendTarget('example.com:99999')).toThrow(EndpointError);
  });

  it('reads shared environments.json profiles alongside the well-known localnet grid', () => {
    const store = openStore(home);
    expect(listEnvironmentProfiles(store).map((p) => p.name)).toEqual(['localnet']);

    const customFile = path.join(home, 'custom-envs.json');
    fs.writeFileSync(
      customFile,
      JSON.stringify({
        default: 'staging',
        environments: [
          { name: 'staging', label: 'Staging', scheme: 'https', hostSuffix: 'staging.example.com' },
          { name: 'broken', scheme: 'ftp', hostSuffix: 'bad.example.com' }
        ]
      })
    );
    const fromEnv = listEnvironmentProfiles(store, { CONSTRUCTIVE_ENVIRONMENTS: customFile });
    expect(fromEnv.map((p) => `${p.name}:${p.backend.apiEndpoint}:${p.source}`)).toEqual([
      'staging:https://api.staging.example.com/graphql:environments-file',
      'localnet:http://api.localhost/graphql:well-known'
    ]);

    const stashConfigDir = path.join(home, '.constructive', 'config');
    fs.mkdirSync(stashConfigDir, { recursive: true });
    fs.writeFileSync(
      path.join(stashConfigDir, 'environments.json'),
      JSON.stringify({
        environments: [{ name: 'qa', scheme: 'https', hostSuffix: 'qa.example.com', port: 8443 }]
      })
    );
    const desktopConfigDir = path.join(stashConfigDir, 'constructive-desktop');
    fs.mkdirSync(desktopConfigDir, { recursive: true });
    fs.writeFileSync(
      path.join(desktopConfigDir, 'environments.json'),
      JSON.stringify({
        environments: [
          { name: 'qa', scheme: 'https', hostSuffix: 'ignored-duplicate.example.com' },
          { name: 'desktop-staging', scheme: 'https', hostSuffix: 'desktop.example.com' }
        ]
      })
    );
    const fromStash = listEnvironmentProfiles(store);
    expect(fromStash.map((p) => `${p.name}:${p.backend.apiEndpoint}`)).toEqual([
      'qa:https://api.qa.example.com:8443/graphql',
      'desktop-staging:https://api.desktop.example.com/graphql',
      'localnet:http://api.localhost/graphql'
    ]);
  });

  it('resolves stored contexts, profiles, domain shorthands, and optional aliases in order', () => {
    const store = openStore(home);
    const existing = backendFromEndpoints({ api: 'https://api.existing.test/graphql' });
    addBackend(store, existing, 'work');

    expect(resolveEnvironmentTarget(store, 'work')).toEqual({ kind: 'existing', name: 'work' });
    expect(resolveEnvironmentTarget(store, 'work', { name: 'work-copy' })).toMatchObject({
      kind: 'resolved',
      name: 'work-copy',
      backend: existing
    });
    expect(resolveEnvironmentTarget(store, 'localnet')).toMatchObject({
      kind: 'resolved',
      name: 'localnet',
      source: 'well-known',
      backend: { apiEndpoint: 'http://api.localhost/graphql' }
    });
    expect(resolveEnvironmentTarget(store, 'https://app.example.com/signup', { name: 'staging' })).toMatchObject({
      kind: 'resolved',
      name: 'staging',
      source: 'shorthand',
      backend: { apiEndpoint: 'https://api.example.com/graphql' }
    });
    expect(resolveEnvironmentTarget(store, 'unknown-env')).toEqual({ kind: 'not-found' });
  });

  it('redacts userinfo with multiple @ signs, scheme-less user:pass@host, query/hash secrets, and incomplete context userinfo', () => {
    const store = openStore(home);

    const expectRedactedError = (fn: () => unknown) => {
      let caught: unknown;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(EndpointError);
      expect((caught as Error).message).not.toContain('supersecret');
      return caught as EndpointError;
    };

    const multiAt = expectRedactedError(() =>
      checkedEndpoint('api', 'https://u:p@supersecret@api.example.test:99999/graphql')
    );
    expect(multiAt.message).toContain('https://api.example.test:99999/graphql');

    const multiAtTarget = expectRedactedError(() =>
      resolveEnvironmentTarget(store, 'https://user:p@supersecret@api.constructive.sh:99999/graphql')
    );
    expect(multiAtTarget.message).toContain('https://api.constructive.sh:99999/graphql');

    const schemelessChecked = expectRedactedError(() =>
      checkedEndpoint('api', 'u:supersecret@api.example.test/graphql')
    );
    expect(schemelessChecked.reason).toBe('userinfo');

    const schemelessTarget = expectRedactedError(() =>
      resolveEnvironmentTarget(store, 'user:supersecret@api.constructive.sh')
    );
    expect(schemelessTarget.reason).toBe('userinfo');

    // Query & fragment secrets stripped across app.*, api.*, and bare-domain URLs
    for (const raw of [
      'https://constructive.sh/?token=supersecret#frag',
      'https://api.constructive.sh/graphql?token=supersecret#frag',
      'https://app.constructive.sh/signup?token=supersecret#frag'
    ]) {
      const resolved = resolveEnvironmentTarget(store, raw);
      expect(resolved.kind).toBe('resolved');
      if (resolved.kind === 'resolved') {
        expect(resolved.backend).toEqual(backendFromEndpoints({ api: 'https://api.constructive.sh/graphql' }));
        expect(JSON.stringify(resolved.backend)).not.toContain('supersecret');
        expect(JSON.stringify(resolved.backend)).not.toContain('frag');
        expect(hostedPagesOrigin(resolved.backend)).toBe('https://app.constructive.sh');
      }
    }

    // Incomplete contexts sanitize apiEndpoint userinfo in readBackend and listBackends
    store.createContext('inc', {
      endpoint: 'https://u:supersecret@api.inc.test/graphql',
      targets: { api: { endpoint: 'https://u:supersecret@api.inc.test/graphql' } }
    });
    expect(readBackend(store, 'inc')).toMatchObject({
      name: 'inc',
      status: 'incomplete',
      apiEndpoint: 'https://api.inc.test/graphql'
    });
    expect(listBackends(store)).toContainEqual(
      expect.objectContaining({
        name: 'inc',
        status: 'incomplete',
        apiEndpoint: 'https://api.inc.test/graphql'
      })
    );
  });

  it('normalizes host case, default ports, trailing /graphql/, and rejects port 0 everywhere', () => {
    const store = openStore(home);
    const canonical = backendFromEndpoints({ api: 'https://api.constructive.sh/graphql' });

    expect(checkedEndpoint('api', 'https://API.CONSTRUCTIVE.SH:443/graphql')).toBe('https://api.constructive.sh/graphql');
    expect(checkedEndpoint('api', 'http://API.LOCALHOST:80/graphql')).toBe('http://api.localhost/graphql');
    expect(backendFromEndpoints({ api: 'https://API.CONSTRUCTIVE.SH:443/graphql' })).toEqual(canonical);
    expect(normalizeBackendTarget('CONSTRUCTIVE.SH')).toEqual(canonical);
    expect(normalizeBackendTarget('constructive.sh:443')).toEqual(canonical);
    expect(normalizeBackendTarget('api.localhost:80')).toEqual(
      backendFromEndpoints({ api: 'http://api.localhost/graphql' })
    );

    // environments.json with explicit default port 443 / 80 normalizes cleanly
    const envFile = path.join(home, 'default-ports.json');
    fs.writeFileSync(
      envFile,
      JSON.stringify({
        environments: [
          { name: 'prod', scheme: 'https', hostSuffix: 'Constructive.SH', port: 443 },
          { name: 'local', scheme: 'http', hostSuffix: 'LOCALHOST', port: 80 }
        ]
      })
    );
    const profiles = listEnvironmentProfiles(store, { CONSTRUCTIVE_ENVIRONMENTS: envFile });
    expect(profiles.find((p) => p.name === 'prod')?.backend).toEqual(canonical);
    expect(profiles.find((p) => p.name === 'local')?.backend).toEqual(
      backendFromEndpoints({ api: 'http://api.localhost/graphql' })
    );

    // Idempotent addBackend and override matching against signed-in context
    addBackend(store, canonical, 'staging');
    selectBackend(store, 'staging');
    saveSession(store, {
      userId: 'u1',
      email: 'a@b.com',
      accessToken: 'tok',
      signedInAt: 1,
      issuedFor: canonical
    }, 'staging');
    expect(addBackend(store, normalizeBackendTarget('CONSTRUCTIVE.SH')!, 'staging')).toEqual({ name: 'staging' });
    expect(addBackend(store, normalizeBackendTarget('constructive.sh:443')!, 'staging')).toEqual({ name: 'staging' });

    const devBackend = backendFromEndpoints({ api: 'http://api.localhost:19999/graphql' });
    addBackend(store, devBackend, 'dev');
    selectBackend(store, 'dev');
    saveSession(store, {
      userId: 'u2',
      email: 'd@b.com',
      accessToken: 'tok2',
      signedInAt: 1,
      issuedFor: devBackend
    }, 'dev');
    expect(
      resolveSession({ store, env: { CONSTRUCTIVE_API_ENDPOINT: 'http://API.LOCALHOST:19999/graphql' } })
    ).toMatchObject({ kind: 'signed-in', source: 'store', context: 'dev' });

    // Trailing slash /graphql/ normalizes to /graphql and preserves localnet + hostedPagesOrigin
    const localSlash = resolveEnvironmentTarget(store, 'http://api.localhost/graphql/');
    expect(localSlash).toMatchObject({
      kind: 'resolved',
      name: 'localnet',
      backend: { apiEndpoint: 'http://api.localhost/graphql' }
    });
    if (localSlash.kind === 'resolved') {
      expect(contextNameFor(localSlash.backend)).toBe('localnet');
      expect(hostedPagesOrigin(localSlash.backend)).toBe('http://app.localhost');
    }

    const remoteSlash = resolveEnvironmentTarget(store, 'https://api.constructive.sh/graphql/');
    expect(remoteSlash).toMatchObject({
      kind: 'resolved',
      name: 'constructive.sh',
      backend: { apiEndpoint: 'https://api.constructive.sh/graphql' }
    });
    if (remoteSlash.kind === 'resolved') {
      expect(hostedPagesOrigin(remoteSlash.backend)).toBe('https://app.constructive.sh');
    }
    // Pre-stored backend with trailing /graphql/ still resolves hostedPagesOrigin for browser SSO
    expect(hostedPagesOrigin(backendFromEndpoints({ api: 'https://api.constructive.sh/graphql/' }))).toBe(
      'https://app.constructive.sh'
    );

    // Port 0 rejected everywhere
    for (const badPort0 of [
      'https://api.constructive.sh:0/graphql',
      'http://api.localhost:0/graphql',
      'https://api.constructive.sh:00/graphql'
    ]) {
      expect(() => checkedEndpoint('api', badPort0)).toThrow(EndpointError);
      expect(() => resolveEnvironmentTarget(store, badPort0)).toThrow(EndpointError);
    }
    for (const badShorthand0 of ['example.com:0', 'api.localhost:0']) {
      expect(() => normalizeBackendTarget(badShorthand0)).toThrow(EndpointError);
      expect(() => resolveEnvironmentTarget(store, badShorthand0)).toThrow(EndpointError);
    }
  });

  it('matches stored contexts case-insensitively before environments.json, handles incomplete stored aliases, and classifies malformed targets as EndpointError', () => {
    const store = openStore(home);
    const custom = backendFromEndpoints({ api: 'https://api.custom-stored.test/graphql' });
    addBackend(store, custom, 'staging');
    addBackend(store, custom, 'myctx');

    const envFile = path.join(home, 'envs.json');
    fs.writeFileSync(
      envFile,
      JSON.stringify({
        environments: [{ name: 'staging', scheme: 'https', hostSuffix: 'from-profile.test' }]
      })
    );

    // STAGING must find existing custom stored staging instead of overwriting from environments.json
    expect(resolveEnvironmentTarget(store, 'STAGING', { env: { CONSTRUCTIVE_ENVIRONMENTS: envFile } })).toEqual({
      kind: 'existing',
      name: 'staging'
    });
    expect(resolveEnvironmentTarget(store, 'MYCTX')).toEqual({ kind: 'existing', name: 'myctx' });

    // Incomplete stored context: bare lookup selects it; aliasing throws EndpointError instead of not-found
    store.createContext('broken', {
      endpoint: 'https://api.broken.test/graphql',
      targets: { api: { endpoint: 'https://api.broken.test/graphql' } }
    });
    expect(resolveEnvironmentTarget(store, 'BROKEN')).toEqual({ kind: 'existing', name: 'broken' });
    expect(() => resolveEnvironmentTarget(store, 'broken', { name: 'alias2' })).toThrow(EndpointError);

    // Malformed targets classify as EndpointError (not not-found)
    for (const malformed of [
      '',
      '   ',
      'javascript:alert(1)',
      'data:text/html,hi',
      'example.com:-1',
      'example.com:100000',
      'localhost:3000',
      '../evil',
      'a..b.com'
    ]) {
      expect(() => resolveEnvironmentTarget(store, malformed)).toThrow(EndpointError);
    }

    // Bare IPv4 throws clear non-grid EndpointError without garbled api.<ip>
    for (const ip of ['127.0.0.1:3000', '8.8.8.8']) {
      let caught: unknown;
      try {
        resolveEnvironmentTarget(store, ip);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(EndpointError);
      expect((caught as EndpointError).reason).toBe('not-derivable');
      expect((caught as Error).message).not.toContain(`api.${ip}`);
    }
  });
});

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { openStore } from '../src/account-store';
import {
  addBackend,
  backendFromEndpoints,
  EndpointError,
  listEnvironmentProfiles,
  normalizeBackendTarget,
  resolveEnvironmentTarget
} from '../src/backend-store';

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

  it('returns null for plain names and throws EndpointError for insecure remote URLs or invalid ports', () => {
    expect(normalizeBackendTarget('staging')).toBeNull();
    expect(normalizeBackendTarget('nonexistent')).toBeNull();
    expect(normalizeBackendTarget('   ')).toBeNull();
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
});

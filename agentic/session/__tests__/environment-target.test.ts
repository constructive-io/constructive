import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { openStore } from '../src/account-store';
import { addBackend, backendFromEndpoints, checkedEndpoint, listEnvironmentProfiles, readBackend, resolveEnvironmentTarget } from '../src/backend-store';

describe('environment target resolution', () => {
  const endpoints = {
    api: 'https://records.example.test/query/',
    auth: 'https://id.example.test/sign-in',
    modules: 'https://services.example.test/modules',
    agent: 'https://automation.example.test/requests',
    compute: 'https://workers.example.test/run',
    storage: 'https://files.example.test/upload'
  };
  let home: string;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-env-target-'));
  });
  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('resolves a named profile and round-trips every explicit target with its site origin', () => {
    const file = path.join(home, 'profiles.json');
    const siteOrigin = 'https://portal.example.test';
    fs.writeFileSync(file, JSON.stringify({ environments: [{ name: 'demo', endpoints, siteOrigin }] }));
    const env = { CONSTRUCTIVE_ENVIRONMENTS: file };
    const store = openStore(home);
    const backend = backendFromEndpoints({ ...endpoints, siteOrigin });
    expect(listEnvironmentProfiles(store, env)).toEqual([{ name: 'demo', backend, source: 'environments-file' }]);
    expect(resolveEnvironmentTarget(store, 'demo', { env })).toEqual({ kind: 'resolved', name: 'demo', backend, source: 'environments-file' });
    addBackend(store, backend, 'saved');
    expect(readBackend(store, 'saved')).toMatchObject({ status: 'complete', backend });
    expect(resolveEnvironmentTarget(store, 'saved', { env })).toMatchObject({ kind: 'existing', name: 'saved' });
  });

  it.each(['example.test', 'https://records.example.test/query/', 'localnet'])('does not infer endpoints for %s', (input) => {
    expect(resolveEnvironmentTarget(openStore(home), input, { env: {} })).toMatchObject({ kind: 'not-found' });
  });

  it('does not list incomplete or legacy hostname profiles', () => {
    const file = path.join(home, 'profiles.json');
    fs.writeFileSync(file, JSON.stringify({ environments: [
      { name: 'incomplete', endpoints: { api: endpoints.api } },
      { name: 'legacy', scheme: 'https', hostSuffix: 'example.test' }
    ] }));
    expect(listEnvironmentProfiles(openStore(home), { CONSTRUCTIVE_ENVIRONMENTS: file })).toEqual([]);
  });

  it('prefers stored contexts case-insensitively and copies all targets when aliasing one', () => {
    const file = path.join(home, 'profiles.json');
    fs.writeFileSync(file, JSON.stringify([{ name: 'staging', endpoints }]));
    const env = { CONSTRUCTIVE_ENVIRONMENTS: file };
    const store = openStore(home);
    const backend = backendFromEndpoints({ ...endpoints, api: 'https://records.example.test/staging' });
    addBackend(store, backend, 'staging');
    expect(resolveEnvironmentTarget(store, 'STAGING', { env })).toEqual({ kind: 'existing', name: 'staging' });
    expect(resolveEnvironmentTarget(store, 'STAGING', { env, name: 'copy' }))
      .toEqual({ kind: 'resolved', source: 'stored-context', name: 'copy', backend });
    store.createContext('broken', { endpoint: endpoints.api, targets: { api: { endpoint: endpoints.api } } });
    expect(resolveEnvironmentTarget(store, 'BROKEN')).toEqual({ kind: 'existing', name: 'broken' });
    expect(() => resolveEnvironmentTarget(store, 'broken', { name: 'copy' })).toThrow(/incomplete/);
    expect(() => resolveEnvironmentTarget(store, '   ')).toThrow(/cannot be empty/);
  });

  it.each(['https://records.example.test:0/query', 'http://localhost:0/query', 'https://records.example.test:00/query'])(
    'rejects an explicitly configured port of zero in %s',
    (url) => expect(() => checkedEndpoint('api', url)).toThrow(/port 0/)
  );

  it('rejects unsafe explicit URLs without displaying credentials or queries', () => {
    expect(() => checkedEndpoint('api', 'https://u:p@hidden@api.example.test:99999/query?token=hidden'))
      .toThrow(/https:\/\/api\.example\.test:99999\/query"/);
    expect(() => checkedEndpoint('api', 'u:hidden@api.example.test/query')).toThrow(/userinfo|user name/);
    expect(() => checkedEndpoint('api', 'https://api.example.test/query?token=hidden#fragment')).toThrow('query string, or fragment');
    expect(() => checkedEndpoint('api', 'https://api.example.test./query')).toThrow('trailing-dot hostname');
    const store = openStore(home);
    store.createContext('inc', { endpoint: endpoints.api, targets: { api: { endpoint: 'https://user:hidden@records.example.test/query' } } });
    expect(readBackend(store, 'inc')).toMatchObject({ status: 'incomplete', apiEndpoint: 'https://records.example.test/query' });
  });
});

import { openStore } from '@agentic-kit/session';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { migrateProjects } from '../src/project-migration';

const ENDPOINTS = ['api', 'auth', 'modules', 'agent', 'compute'].map((plane) => `http://${plane}.localhost/graphql`);
const HASH = createHash('sha256').update(JSON.stringify(ENDPOINTS)).digest('hex');

const targets = () => ({
  api: { endpoint: ENDPOINTS[0] },
  auth: { endpoint: ENDPOINTS[1] },
  modules: { endpoint: ENDPOINTS[2] },
  agent: { endpoint: ENDPOINTS[3] },
  compute: { endpoint: ENDPOINTS[4] }
});

const endpointsOf = (name: string) => [
  { name: 'app', kind: 'graphql', url: `http://api-${name}.localhost/graphql`, tags: ['role:data', 'sdk:app'] },
  { name: 'auth', kind: 'graphql', url: `http://auth-${name}.localhost/graphql`, tags: ['role:auth', 'sdk:auth'] },
  { name: 'admin', kind: 'graphql', url: `http://admin-${name}.localhost/graphql`, tags: ['role:admin', 'sdk:admin'] },
  { name: 'storage', kind: 'graphql', url: `http://storage-${name}.localhost/graphql`, tags: ['role:storage'] }
];

let stash: string;
const config = () => path.join(stash, '.constructive', 'config');

function seedLegacy(): void {
  fs.mkdirSync(path.join(config(), 'contexts'), { recursive: true });
  fs.writeFileSync(path.join(config(), 'settings.json'), JSON.stringify({ currentContext: 'localnet' }));
  fs.writeFileSync(path.join(config(), 'contexts', 'localnet.json'), JSON.stringify({
    name: 'localnet',
    endpoint: ENDPOINTS[0],
    targets: targets(),
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
    apps: [
      { id: '01a250dd-ca7f-778c-ab4d-3c41942a4a95', name: 'todo22', ownerId: 'user-1', endpoints: endpointsOf('todo22') },
      { id: '01a25001-d105-74aa-a76b-9fcb63ef9629', name: 'scripts', ownerId: 'user-2', endpoints: endpointsOf('scripts') }
    ]
  }));
  fs.writeFileSync(path.join(config(), 'projects.json'), JSON.stringify({
    p1: {
      name: 'todo22',
      apis: [{ network: 'localnet', app: '01a250dd-ca7f-778c-ab4d-3c41942a4a95' }],
      desktop: {
        scope: { userId: 'user-1', backend: HASH },
        cwd: '/tmp/todo22',
        createdAt: 1796662957034,
        rightTabs: ['git'],
        databaseId: '01a250dd-ca7f-778c-ab4d-3c41942a4a95',
        databaseState: 'ready'
      },
      id: 'p1'
    },
    p2: {
      name: 'scripts',
      apis: [{ network: 'localnet', app: '01a25001-d105-74aa-a76b-9fcb63ef9629' }],
      desktop: { cwd: '/tmp/scripts', createdAt: 1796720000000 },
      id: 'p2'
    },
    p3: {
      name: 'unmapped',
      apis: [],
      desktop: { scope: { userId: 'user-3', backend: 'not-a-context-hash' }, cwd: '/tmp/unmapped', createdAt: 1796721000000 },
      id: 'p3'
    }
  }));
}

beforeEach(() => {
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-migration-'));
});

afterEach(() => {
  fs.rmSync(stash, { recursive: true, force: true });
});

describe('the first-run project migration', () => {
  it('folds the keyed store into the array store with embedded endpoints, and strips the context apps', () => {
    seedLegacy();
    const store = openStore(stash);

    expect(migrateProjects(store)).toBe(3);

    const projects = store.listProjects();
    const todo22 = projects.find((project) => project.id === 'p1')!;
    expect(todo22).toMatchObject({
      name: 'todo22',
      createdAt: 1796662957034,
      scope: { userId: 'user-1', network: 'localnet' },
      apis: [{ network: 'localnet', app: '01a250dd-ca7f-778c-ab4d-3c41942a4a95', name: 'todo22', endpoints: endpointsOf('todo22') }]
    });
    expect(todo22.desktop).toEqual({ cwd: '/tmp/todo22', rightTabs: ['git'] });

    // No desktop scope: the app's owner gives the account, and the link's network gives the network.
    expect(projects.find((project) => project.id === 'p2')).toMatchObject({
      createdAt: 1796720000000,
      scope: { userId: 'user-2', network: 'localnet' },
      apis: [{ network: 'localnet', app: '01a25001-d105-74aa-a76b-9fcb63ef9629', name: 'scripts', endpoints: endpointsOf('scripts') }]
    });

    // A backend hash no context matches keeps the best-effort scope: the active context.
    expect(projects.find((project) => project.id === 'p3')).toMatchObject({
      scope: { userId: 'user-3', network: 'localnet' },
      apis: []
    });

    const context = JSON.parse(fs.readFileSync(path.join(config(), 'contexts', 'localnet.json'), 'utf8'));
    expect(context).not.toHaveProperty('apps');
    expect(context.targets).toEqual(targets());
  });

  it('is a no-op once the store is an array', () => {
    seedLegacy();
    const store = openStore(stash);

    expect(migrateProjects(store)).toBe(3);
    expect(migrateProjects(store)).toBe(0);
  });

  it('leaves the legacy store in place when an entry has no account to own it', () => {
    seedLegacy();
    const raw = JSON.parse(fs.readFileSync(path.join(config(), 'projects.json'), 'utf8'));
    delete raw.p2.desktop;
    delete raw.p2.apis[0].app;
    raw.p2.apis = [];
    fs.writeFileSync(path.join(config(), 'projects.json'), JSON.stringify(raw));
    const store = openStore(stash);

    expect(migrateProjects(store)).toBe(0);
    // The old file is still there for a later run with a signed-in account.
    expect(store.readLegacyProjects()).toHaveLength(3);
    const context = JSON.parse(fs.readFileSync(path.join(config(), 'contexts', 'localnet.json'), 'utf8'));
    expect(context.apps).toHaveLength(2);
  });
});

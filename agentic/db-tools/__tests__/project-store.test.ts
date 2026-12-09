import { branchDatabaseName, type ProjectApi, upsertProjectApi } from '../src/project-store';
import { memoryProjectStore } from './fake-backend';

const api = (network: string, app: string, name = 'myapp'): ProjectApi => ({ network, app, name, endpoints: [] });

describe('upsertProjectApi', () => {
  it('writes the entry, its scope and its creation time in one write', () => {
    const store = memoryProjectStore();

    const project = upsertProjectApi(store, 'p1', api('localnet', 'db-1'), { userId: 'u1', name: 'myapp' });

    expect(project).toMatchObject({
      id: 'p1',
      name: 'myapp',
      scope: { userId: 'u1', network: 'localnet' },
      apis: [api('localnet', 'db-1')]
    });
    expect(project.createdAt).toEqual(expect.any(Number));
  });

  it('replaces the entry for one network in place, so the primary database stays first', () => {
    const store = memoryProjectStore();
    upsertProjectApi(store, 'p1', api('localnet', 'db-1'), { userId: 'u1', name: 'myapp' });
    upsertProjectApi(store, 'p1', api('devnet', 'db-2'), { userId: 'u1', name: 'myapp' });

    const project = upsertProjectApi(store, 'p1', api('localnet', 'db-3'), { userId: 'u1', name: 'myapp' });

    expect(project.apis).toEqual([api('localnet', 'db-3'), api('devnet', 'db-2')]);
    expect(project.scope).toEqual({ userId: 'u1', network: 'localnet' });
  });

  it('keeps the name and creation time a project already has', () => {
    const store = memoryProjectStore();
    const first = upsertProjectApi(store, 'p1', api('localnet', 'db-1'), { userId: 'u1', name: 'myapp' });

    const second = upsertProjectApi(store, 'p1', api('localnet', 'db-2'), { userId: 'u2', name: 'another' });

    expect(second.name).toBe('myapp');
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.scope).toEqual({ userId: 'u1', network: 'localnet' });
  });

  it('writes the project folder path as a core field', () => {
    const store = memoryProjectStore();

    const project = upsertProjectApi(store, 'p1', api('localnet', 'db-1'), { userId: 'u1', name: 'myapp', cwd: '/work/myapp' });

    expect(project.cwd).toBe('/work/myapp');
    expect(store.getProject('p1')?.cwd).toBe('/work/myapp');
  });

  it('keeps a folder path the entry already has when the caller gives none', () => {
    const store = memoryProjectStore();
    upsertProjectApi(store, 'p1', api('localnet', 'db-1'), { userId: 'u1', name: 'myapp', cwd: '/work/myapp' });

    const project = upsertProjectApi(store, 'p1', api('localnet', 'db-2'), { userId: 'u1', name: 'myapp' });

    expect(project.cwd).toBe('/work/myapp');
  });
});

describe('branchDatabaseName', () => {
  it('joins the project name and the branch', () => {
    expect(branchDatabaseName('todo22', 'feature-login')).toBe('todo22-feature-login');
  });

  it('turns a branch with separators into a database name', () => {
    expect(branchDatabaseName('todo22', 'Feature/Login Screen')).toBe('todo22-feature-login-screen');
  });

  it('keeps the name within 63 characters', () => {
    const name = branchDatabaseName('a'.repeat(60), 'feature-login')!;
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name.startsWith('a')).toBe(true);
  });

  it('gives no suggestion for a branch with nothing usable', () => {
    expect(branchDatabaseName('todo22', '///')).toBeUndefined();
  });
});

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The exports map closes the package to what it names, and Node does no extension or index
// searching inside it. Before the map existed every deep import was open, and consumers import
// extensionless (`@constructive-io/graphql-codegen/core/codegen/orm`). This test installs the
// built dist as the package in a bare folder and asks Node itself to resolve the import forms
// the packed layout must keep. It needs a built dist: run the package build first.
describe('the packed layout', () => {
  const root = path.join(__dirname, '..', '..');
  const dist = path.join(root, 'dist');
  let sandbox: string;

  const resolve = (specifier: string): { ok: boolean; output: string } => {
    try {
      const output = execFileSync(process.execPath, ['-e', `process.stdout.write(require.resolve(${JSON.stringify(specifier)}))`], {
        cwd: sandbox,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { ok: true, output };
    } catch {
      return { ok: false, output: '' };
    }
  };

  beforeAll(() => {
    sandbox = mkdtempSync(path.join(os.tmpdir(), 'codegen-packed-'));
    const scope = path.join(sandbox, 'node_modules', '@constructive-io');
    mkdirSync(scope, { recursive: true });
    symlinkSync(dist, path.join(scope, 'graphql-codegen'), 'dir');
  });

  afterAll(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  it.each([
    ['the root', '@constructive-io/graphql-codegen', 'index.js'],
    ['the endpoint registry reader', '@constructive-io/graphql-codegen/endpoint-registry', 'endpoint-registry.js'],
    ['an extensionless deep directory import', '@constructive-io/graphql-codegen/core/codegen/orm', 'orm/index.js'],
    ['an extensionless deep file import', '@constructive-io/graphql-codegen/core/codegen/orm/client-generator', 'client-generator.js'],
    ['a deep import with its extension', '@constructive-io/graphql-codegen/core/codegen/orm/index.js', 'orm/index.js'],
  ])('resolves %s', (_label, specifier, tail) => {
    const resolved = resolve(specifier);
    expect(resolved.ok).toBe(true);
    expect(resolved.output.replace(/\\/g, '/')).toContain(tail);
  });
});

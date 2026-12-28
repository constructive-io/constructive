import fs from 'fs';
import { sync as globSync } from 'glob';
import os from 'os';
import path from 'path';

import { PgpmPackage } from '../../src/core/class/pgpm';
import { globPaths, globPattern, toPosixPath } from '../../src/utils/glob';

const writeModuleAt = (moduleDir: string, name: string) => {
  fs.mkdirSync(path.join(moduleDir, 'deploy'), { recursive: true });
  fs.writeFileSync(
    path.join(moduleDir, `${name}.control`),
    `comment = '${name}'\ndefault_version = '0.0.1'\n`
  );
  fs.writeFileSync(
    path.join(moduleDir, 'pgpm.plan'),
    `%syntax-version=1.0.0\n%project=${name}\n\n`
  );
  fs.writeFileSync(
    path.join(moduleDir, 'package.json'),
    JSON.stringify({ name, version: '0.0.1' }, null, 2)
  );
  return moduleDir;
};

describe('glob pattern building', () => {
  it('never emits backslashes, which glob treats as escapes', () => {
    expect(globPattern('C:\\Users\\dev\\workspace', 'packages/*')).toBe(
      'C:/Users/dev/workspace/packages/*'
    );
    expect(globPattern('C:\\Users\\dev\\decryption', 'pgpm-modules\\*')).toBe(
      'C:/Users/dev/decryption/pgpm-modules/*'
    );
    expect(
      globPattern('C:\\Users\\dev\\decryption', 'extensions', '{*,@*/*}')
    ).toBe('C:/Users/dev/decryption/extensions/{*,@*/*}');
    expect(
      globPattern(
        'C:\\Users\\dev\\decryption\\extensions\\@pgpm\\base32',
        '**/*.control'
      )
    ).toBe('C:/Users/dev/decryption/extensions/@pgpm/base32/**/*.control');
    expect(toPosixPath('packages\\my-module')).toBe('packages/my-module');
  });

  it('documents that a backslash pattern matches nothing while globPaths succeeds', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pgpm-glob-'));
    fs.mkdirSync(path.join(dir, 'packages', 'mod'), { recursive: true });

    const escaped = `${toPosixPath(dir)}\\packages\\*`;
    expect(globSync(escaped)).toEqual([]);
    expect(globSync(globPattern(dir, 'packages/*'))).toHaveLength(1);
    expect(globPaths(dir, 'packages\\*')).toHaveLength(1);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('workspace module discovery', () => {
  let workspace: string;

  beforeAll(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'pgpm-workspace-'));
    fs.writeFileSync(
      path.join(workspace, 'pgpm.json'),
      JSON.stringify({ packages: ['pgpm-modules/*', 'packages/*'] }, null, 2)
    );

    // Workspace modules declared via packages globs
    writeModuleAt(path.join(workspace, 'pgpm-modules', 'dcrypt-vault'), 'dcrypt-vault');
    writeModuleAt(path.join(workspace, 'packages', 'alpha'), 'alpha');
    writeModuleAt(
      path.join(workspace, 'packages', 'nested-pkg', 'sub'),
      'nested-control'
    );

    // Unscoped and scoped installed extensions
    writeModuleAt(path.join(workspace, 'extensions', 'pgpm-verify'), 'pgpm-verify');
    writeModuleAt(
      path.join(workspace, 'extensions', '@pgpm', 'base32'),
      'pgpm-base32'
    );
    writeModuleAt(
      path.join(workspace, 'extensions', '@pgpm', 'totp'),
      'pgpm-totp'
    );

    // Excluded by workspace membership rules and node_modules filter
    writeModuleAt(path.join(workspace, 'other', 'ignored'), 'ignored-outside');
    writeModuleAt(
      path.join(workspace, 'packages', 'alpha', 'node_modules', 'dep'),
      'ignored-node-module'
    );
  });

  afterAll(() => {
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  it('discovers workspace packages, scoped/unscoped extensions, and recursive .control files', () => {
    const pkg = new PgpmPackage(workspace);
    const modules = pkg.listModules();

    expect(pkg.allowedDirs).toHaveLength(3);
    expect(Object.keys(modules).sort()).toEqual([
      'alpha',
      'dcrypt-vault',
      'nested-control',
      'pgpm-base32',
      'pgpm-totp',
      'pgpm-verify'
    ]);

    expect(modules['dcrypt-vault'].path).toBe('pgpm-modules/dcrypt-vault');
    expect(modules['pgpm-verify'].path).toBe('extensions/pgpm-verify');
    expect(modules['pgpm-base32'].path).toBe('extensions/@pgpm/base32');
    expect(modules['pgpm-totp'].path).toBe('extensions/@pgpm/totp');
    expect(modules['nested-control'].path).toBe('packages/nested-pkg/sub');
  });

  it('excludes undeclared directories and node_modules', () => {
    const pkg = new PgpmPackage(workspace);
    const modules = pkg.listModules();

    expect(modules['ignored-outside']).toBeUndefined();
    expect(modules['ignored-node-module']).toBeUndefined();
  });

  it('discovers all workspace modules from a nested module cwd', () => {
    const pkg = new PgpmPackage(path.join(workspace, 'pgpm-modules', 'dcrypt-vault'));
    const modules = pkg.getModuleMap();

    expect(Object.keys(modules).sort()).toEqual([
      'alpha',
      'dcrypt-vault',
      'nested-control',
      'pgpm-base32',
      'pgpm-totp',
      'pgpm-verify'
    ]);
  });
});

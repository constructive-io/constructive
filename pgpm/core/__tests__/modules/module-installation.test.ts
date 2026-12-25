import fs from 'fs';
import * as glob from 'glob';
import path from 'path';

import { PgpmPackage } from '../../src/core/class/pgpm';
import { TestFixture } from '../../test-utils';

let fixture: TestFixture;
let mod: PgpmPackage;

beforeEach(() => {
  fixture = new TestFixture('sqitch', 'publish');
  mod = fixture.getModuleProject(['.'], 'totp')!;
});

afterEach(() => {
  fixture.cleanup();
});

describe('installModule()', () => {
  it('installs a package and updates package.json dependencies', async () => {
    await mod.installModules('@pgpm-testing/base32@1.2.0');

    const extDir = path.join(
            mod.getWorkspacePath()!,
            'extensions/@pgpm-testing/base32'
    );

    const files = glob
      .sync('**/*', {
        cwd: extDir,
        nodir: true
      })
      .map(f => f.replace(/\\/g, '/'));

    expect(files.sort()).toMatchSnapshot();
    expect(fs.existsSync(path.join(extDir, 'pgpm.plan'))).toBe(true);

    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(mod.getModulePath()!, 'package.json'), 'utf-8')
    );
    expect(pkgJson.dependencies).toBeDefined();
    expect(pkgJson.dependencies['@pgpm-testing/base32']).toBe('1.2.0');

    const controlFileContent = mod.getModuleControlFile();
    expect(controlFileContent).toMatchSnapshot();
  });

  it('installs a package with recursive dependencies', async () => {
    await mod.installModules('@pgpm-testing/totp@1.2.0');

    const extDir = path.join(mod.getWorkspacePath()!, 'extensions');
    
    expect(fs.existsSync(path.join(extDir, '@pgpm-testing/totp/pgpm.plan'))).toBe(true);
    expect(fs.existsSync(path.join(extDir, '@pgpm-testing/base32/pgpm.plan'))).toBe(true);
    expect(fs.existsSync(path.join(extDir, '@pgpm-testing/verify/pgpm.plan'))).toBe(true);

    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(mod.getModulePath()!, 'package.json'), 'utf-8')
    );
    expect(pkgJson.dependencies['@pgpm-testing/totp']).toBe('1.2.0');
  });

  it('preserves the order of declared requirements through installation and deploy resolution', async () => {
    const ordered = ['uuid-ossp', 'pgcrypto', ...mod.getRequiredModules()];
    mod.setModuleDependencies([...new Set(ordered)]);
    await mod.installModules('@pgpm-testing/base32@1.2.0');

    const project = new PgpmPackage(mod.getModulePath()!);
    expect(project.getRequiredModules().slice(0, 2)).toEqual(['uuid-ossp', 'pgcrypto']);
    expect(project.getModuleExtensions().resolved.slice(0, 2)).toEqual(['uuid-ossp', 'pgcrypto']);
  });

  it('throws if package.json does not exist in module', async () => {
    fs.rmSync(path.join(mod.getModulePath()!, 'package.json'));
    await expect(
      mod.installModules('@pgpm-testing/base32@1.2.0')
    ).rejects.toThrow(/No package\.json found/);
  });
});

describe('workspace-level install', () => {
  let workspace: PgpmPackage;

  beforeEach(() => {
    workspace = new PgpmPackage(fixture.getFixturePath('.'));
  });

  it('installs at the workspace root and records versions in pgpm.json', async () => {
    await workspace.installModules('@pgpm-testing/base32@1.2.0');

    const extDir = path.join(
      workspace.getWorkspacePath()!,
      'extensions/@pgpm-testing/base32'
    );
    expect(fs.existsSync(path.join(extDir, 'pgpm.plan'))).toBe(true);

    const config = JSON.parse(
      fs.readFileSync(path.join(workspace.getWorkspacePath()!, 'pgpm.json'), 'utf-8')
    );
    expect(config.dependencies['@pgpm-testing/base32']).toBe('1.2.0');
    expect(workspace.getWorkspaceDependencies()['@pgpm-testing/base32']).toBe('1.2.0');
  });

  it('records the requested package version, not a dependency version', async () => {
    // routing@5.0.0 depends on catalog@4.0.0 and routing-platform@4.0.0;
    // the recorded pin must be the requested package's own version.
    await workspace.installModules('@constructive-db/routing@5.0.0');

    const config = JSON.parse(
      fs.readFileSync(path.join(workspace.getWorkspacePath()!, 'pgpm.json'), 'utf-8')
    );
    expect(config.dependencies['@constructive-db/routing']).toBe('5.0.0');
  });

  it('installWorkspaceDependencies installs pinned deps and skips installed ones', async () => {
    const configPath = path.join(workspace.getWorkspacePath()!, 'pgpm.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    config.dependencies = { '@pgpm-testing/base32': '1.2.0' };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

    const installed = await workspace.installWorkspaceDependencies();
    expect(installed).toEqual(['@pgpm-testing/base32@1.2.0']);

    const again = await workspace.installWorkspaceDependencies();
    expect(again).toEqual([]);

    const forced = await workspace.installWorkspaceDependencies({ force: true });
    expect(forced).toEqual(['@pgpm-testing/base32@1.2.0']);
  });

  it('a later pin\'s dependencies never replace an earlier pin, so deploy order follows requires', async () => {
    // errors@0.47.1 requires pgpm-defaults; stamps@0.46.0 depends on the older
    // errors@0.46.0, whose control file does not.
    const configPath = path.join(workspace.getWorkspacePath()!, 'pgpm.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    config.dependencies = { '@pgpm/errors': '0.47.1', '@pgpm/stamps': '0.46.0' };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

    await workspace.installWorkspaceDependencies();

    const installedVersion = (pkg: string) => JSON.parse(
      fs.readFileSync(path.join(workspace.getWorkspacePath()!, 'extensions', pkg, 'package.json'), 'utf-8')
    ).version;
    expect(installedVersion('@pgpm/errors')).toBe('0.47.1');
    expect(installedVersion('@pgpm/stamps')).toBe('0.46.0');

    const reloaded = new PgpmPackage(workspace.getWorkspacePath()!);
    const modules = reloaded.getModuleMap();
    expect(modules.errors.requires).toContain('pgpm-defaults');

    const { resolved } = await reloaded.resolveWorkspaceExtensionDependencies();
    for (const name of Object.keys(modules)) {
      for (const req of modules[name].requires) {
        expect(resolved.indexOf(req)).toBeLessThan(resolved.indexOf(name));
      }
    }
  });

  it('keeps the highest version of a module that only arrives as a dependency', async () => {
    // totp@1.1.0 depends on base32@1.1.0 and verify@1.1.0; the earlier base32@1.2.0
    // brought verify@1.2.0, which must not be downgraded.
    await workspace.installModules('@pgpm-testing/base32@1.2.0', '@pgpm-testing/totp@1.1.0');

    const installedVersion = (pkg: string) => JSON.parse(
      fs.readFileSync(path.join(workspace.getWorkspacePath()!, 'extensions', pkg, 'package.json'), 'utf-8')
    ).version;
    expect(installedVersion('@pgpm-testing/totp')).toBe('1.1.0');
    expect(installedVersion('@pgpm-testing/base32')).toBe('1.2.0');
    expect(installedVersion('@pgpm-testing/verify')).toBe('1.2.0');
  });
});

describe('modulesInstalled()', () => {
  it('returns empty arrays when no modules are installed', () => {
    const result = mod.modulesInstalled(['@pgpm-testing/base32', '@pgpm-testing/faker']);
    
    expect(result.installed).toEqual([]);
    expect(result.installedVersions).toEqual({});
  });

  it('returns installed modules after installation', async () => {
    await mod.installModules('@pgpm-testing/base32@1.2.0');
    
    const result = mod.modulesInstalled(['@pgpm-testing/base32', '@pgpm-testing/faker']);
    
    expect(result.installed).toEqual(['@pgpm-testing/base32']);
    expect(result.installedVersions).toEqual({
      '@pgpm-testing/base32': '1.2.0'
    });
  });

  it('returns empty arrays when package.json does not exist', () => {
    fs.rmSync(path.join(mod.getModulePath()!, 'package.json'));
    
    const result = mod.modulesInstalled(['@pgpm-testing/base32']);
    
    expect(result.installed).toEqual([]);
    expect(result.installedVersions).toEqual({});
  });
});

describe('getInstalledModules()', () => {
  it('returns empty arrays when no modules are installed', () => {
    const result = mod.getInstalledModules();
    
    expect(result.installed).toEqual([]);
    expect(result.installedVersions).toEqual({});
  });

  it('returns all installed modules after installation', async () => {
    await mod.installModules('@pgpm-testing/base32@1.2.0');
    
    const result = mod.getInstalledModules();
    
    expect(result.installed).toEqual(['@pgpm-testing/base32']);
    expect(result.installedVersions).toEqual({
      '@pgpm-testing/base32': '1.2.0'
    });
  });

  it('returns empty arrays when package.json does not exist', () => {
    fs.rmSync(path.join(mod.getModulePath()!, 'package.json'));
    
    const result = mod.getInstalledModules();
    
    expect(result.installed).toEqual([]);
    expect(result.installedVersions).toEqual({});
  });
});

describe('upgradeModules()', () => {
  it('returns empty updates when no modules are installed', async () => {
    const result = await mod.upgradeModules();
    
    expect(result.updates).toEqual([]);
    expect(result.affectedModules).toEqual([]);
  });

  it('performs dry run without making changes', async () => {
    await mod.installModules('@pgpm-testing/base32@1.1.0');
    
    const result = await mod.upgradeModules({ dryRun: true });
    
    expect(result.updates.length).toBe(1);
    expect(result.updates[0].name).toBe('@pgpm-testing/base32');
    expect(result.updates[0].oldVersion).toBe('1.1.0');
    expect(result.updates[0].newVersion).toBe('1.2.0');
    expect(result.affectedModules).toEqual([]);
    
    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(mod.getModulePath()!, 'package.json'), 'utf-8')
    );
    expect(pkgJson.dependencies['@pgpm-testing/base32']).toBe('1.1.0');
  });

  it('upgrades modules from 1.1.0 to 1.2.0', async () => {
    await mod.installModules('@pgpm-testing/base32@1.1.0');
    
    let pkgJson = JSON.parse(
      fs.readFileSync(path.join(mod.getModulePath()!, 'package.json'), 'utf-8')
    );
    expect(pkgJson.dependencies['@pgpm-testing/base32']).toBe('1.1.0');
    
    const result = await mod.upgradeModules();
    
    expect(result.updates.length).toBe(1);
    expect(result.updates[0].name).toBe('@pgpm-testing/base32');
    expect(result.updates[0].oldVersion).toBe('1.1.0');
    expect(result.updates[0].newVersion).toBe('1.2.0');
    
    pkgJson = JSON.parse(
      fs.readFileSync(path.join(mod.getModulePath()!, 'package.json'), 'utf-8')
    );
    expect(pkgJson.dependencies['@pgpm-testing/base32']).toBe('1.2.0');
  });

  it('upgrades specific modules when specified', async () => {
    await mod.installModules('@pgpm-testing/base32@1.1.0');
    
    const result = await mod.upgradeModules({ 
      modules: ['@pgpm-testing/base32'],
      dryRun: true 
    });
    
    expect(result.updates.length).toBe(1);
    expect(result.updates[0].name).toBe('@pgpm-testing/base32');
    expect(result.updates[0].oldVersion).toBe('1.1.0');
    expect(result.updates[0].newVersion).toBe('1.2.0');
    expect(result.affectedModules).toEqual([]);
  });

  it('returns empty updates when specified modules are not installed', async () => {
    await mod.installModules('@pgpm-testing/base32@1.1.0');
    
    const result = await mod.upgradeModules({ 
      modules: ['@pgpm-testing/nonexistent'],
      dryRun: true 
    });
    
    expect(result.updates).toEqual([]);
    expect(result.affectedModules).toEqual([]);
  });

  it('reports no updates when already at latest version', async () => {
    await mod.installModules('@pgpm-testing/base32@1.2.0');
    
    const result = await mod.upgradeModules({ dryRun: true });
    
    expect(result.updates).toEqual([]);
    expect(result.affectedModules).toEqual([]);
  });
});

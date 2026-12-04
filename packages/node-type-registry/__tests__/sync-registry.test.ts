import { execFileSync, spawnSync } from 'child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

const SCRIPT = join(__dirname, '..', 'scripts', 'sync-registry.mjs');

/** A git repository at `root` with `files` committed. */
function repo(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.email=test@example.com', '-c', 'user.name=test', ...args], { cwd: root, stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'files');
}

describe('sync-registry', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sync-registry-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('removes nothing and stops when a file under src/ that git does not track would be removed', () => {
    const upstream = join(dir, 'db');
    repo(upstream, { 'packages/node-type-registry/src/index.ts': 'export {};\n' });
    const here = join(dir, 'here');
    repo(here, { 'src/index.ts': 'export {};\n', 'src/gone.ts': 'export {};\n' });
    mkdirSync(join(here, 'scripts'));
    copyFileSync(SCRIPT, join(here, 'scripts', 'sync-registry.mjs'));
    writeFileSync(join(here, 'src', 'local.ts'), '// a file of the person, not committed\n');

    const run = spawnSync('node', [join(here, 'scripts', 'sync-registry.mjs'), upstream], { encoding: 'utf8' });

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('src/local.ts');
    expect(existsSync(join(here, 'src', 'local.ts'))).toBe(true);
    expect(existsSync(join(here, 'src', 'gone.ts'))).toBe(true);
  });

  it('replaces nothing and stops when upstream has a file that is here but untracked, with other text', () => {
    const upstream = join(dir, 'db');
    repo(upstream, { 'packages/node-type-registry/src/index.ts': 'export {};\n', 'packages/node-type-registry/src/new.ts': 'export const a = 1;\n' });
    const here = join(dir, 'here');
    repo(here, { 'src/index.ts': 'export {};\n' });
    mkdirSync(join(here, 'scripts'));
    copyFileSync(SCRIPT, join(here, 'scripts', 'sync-registry.mjs'));
    writeFileSync(join(here, 'src', 'new.ts'), '// the person\'s own work\n');

    const run = spawnSync('node', [join(here, 'scripts', 'sync-registry.mjs'), upstream], { encoding: 'utf8' });

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('src/new.ts');
    expect(readFileSync(join(here, 'src', 'new.ts'), 'utf8')).toBe("// the person's own work\n");
  });
});

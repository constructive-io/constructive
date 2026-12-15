// `npm pack dist` (and `npm publish dist`) rewrite nothing: a `workspace:`
// dependency spec in the copied manifest would reach npm verbatim and the
// tarball would not install anywhere. pnpm and lerna substitute at publish
// time, but the packed artifact is what QA installs, so the substitution is
// done here, at build time, with the same semantics makage's check-publish
// uses to validate: `workspace:*` becomes the package's exact version,
// `workspace:^`/`workspace:~` the ranged one, an explicit range passes through.

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, '..', 'dist', 'package.json');
const require = createRequire(join(here, '..', 'package.json'));

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const workspaceVersion = (name) => {
  let resolved;
  try {
    resolved = require.resolve(`${name}/package.json`);
  } catch {
    throw new Error(
      `prepare-dist-manifest: ${name} is not installed where ${manifest.name} can resolve it — ` +
        'build the workspace dependency first'
    );
  }
  return JSON.parse(readFileSync(resolved, 'utf8')).version;
};

const rewrite = (spec, name) => {
  const range = spec.slice('workspace:'.length);
  const version = workspaceVersion(name);
  if (version === undefined) {
    throw new Error(`prepare-dist-manifest: ${name} has no version in its package.json`);
  }
  if (range === '' || range === '*') return version;
  if (range === '^' || range === '~') return `${range}${version}`;
  return range;
};

let rewritten = 0;
for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
  const deps = manifest[field];
  if (!deps) continue;
  for (const [name, spec] of Object.entries(deps)) {
    if (typeof spec === 'string' && spec.startsWith('workspace:')) {
      deps[name] = rewrite(spec, name);
      rewritten++;
    }
  }
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`prepare-dist-manifest: ${rewritten} workspace: spec(s) rewritten in dist/package.json`);

// Writes the exports map of dist/package.json for the packed layout.
//
// An exports map closes the package: without one every deep import is open, with one only what
// it names resolves, and Node does no extension or index searching inside it. Consumers import
// this package deep and extensionless (`@constructive-io/graphql-codegen/core/codegen/orm`), so
// the map names every compiled file exactly: each `.js` as its extensionless self, each directory
// index as the directory, and a `"./*": "./*"` pass-through for paths written with their extension.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'esm') continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

const entries = {};
for (const full of walk(dist)) {
  if (!full.endsWith('.js') || full.endsWith('.d.ts')) continue;
  const rel = `./${path.relative(dist, full).split(path.sep).join('/')}`;
  const extensionless = rel.slice(0, -'.js'.length);
  const types = `${extensionless}.d.ts`;
  const target = existsSync(path.join(dist, types)) ? { types: types, default: rel } : { default: rel };
  entries[extensionless] = target;
  if (extensionless.endsWith('/index')) entries[extensionless.slice(0, -'/index'.length)] = target;
}
delete entries['.'];

const file = path.join(dist, 'package.json');
const pkg = JSON.parse(readFileSync(file, 'utf8'));
pkg.exports = {
  '.': { types: './index.d.ts', default: './index.js' },
  './endpoint-registry': {
    types: './core/codegen/templates/endpoint-registry.d.ts',
    default: './core/codegen/templates/endpoint-registry.js',
  },
  ...Object.fromEntries(Object.entries(entries).sort()),
  './*': './*',
};
writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
console.log(`write-exports: ${Object.keys(entries).length} deep entries`);

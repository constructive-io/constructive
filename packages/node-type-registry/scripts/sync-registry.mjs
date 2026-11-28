#!/usr/bin/env node
// constructive-db owns the registry source; this package publishes a copy of it. This script copies src/ from a
// constructive-db checkout. With --check it changes nothing, lists each file that differs, and exits 1 if one does.
//
//   node scripts/sync-registry.mjs [--check] <constructive-db checkout>

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The files under src/ that only one repository has: constructive-db's seed SQL generator and audit, and this
// package's generators of its JSON files and reference pages. Each repository keeps its own tests.
const OWN = {
  'constructive-db': ['src/audit/', 'src/generate.ts'],
  constructive: ['src/codegen/generate-json.ts', 'src/codegen/generate-reference.ts']
};

const args = process.argv.slice(2);
const check = args.includes('--check');
const [checkout, ...extra] = args.filter((arg) => arg !== '--check');
if (!checkout || extra.length) fail('Usage: node scripts/sync-registry.mjs [--check] <constructive-db checkout>');

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const upstream = join(checkout, 'packages', 'node-type-registry');
if (!existsSync(join(upstream, 'src', 'index.ts'))) {
  fail(`${upstream} has no registry source (src/index.ts). Give the path of a constructive-db checkout.`);
}

const owned = (repo, file) => OWN[repo].some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

// The files under src/ as git lists them, so nothing git does not keep (an editor's or a system's file) is copied or
// compared: what constructive-db tracks, and here also the files a sync just copied and git does not ignore.
function files(root, { untracked }) {
  try {
    const listed = execFileSync('git', ['ls-files', '-z', ...(untracked ? ['--cached', '--others', '--exclude-standard'] : []), '--', 'src'], { cwd: root, encoding: 'utf8' });
    return [...new Set(listed.split('\0').filter(Boolean))].filter((file) => existsSync(join(root, file))).sort();
  } catch (err) {
    fail(`git could not list the files of ${root} (${err.message.split('\n')[0]}). Give the path of a git checkout of constructive-db, and run this in a git checkout of constructive.`);
  }
}

const shared = files(upstream, { untracked: false }).filter((file) => !owned('constructive-db', file));
const clash = shared.filter((file) => owned('constructive', file));
if (clash.length) {
  fail(`constructive-db now has ${clash.join(', ')}, which this package keeps as its own. Rename one of them, or take it out of OWN.`);
}
const kept = new Set(shared);
const changes = [
  ...shared.filter((file) => !existsSync(join(here, file))).map((file) => ({ kind: 'missing', file })),
  ...shared
    .filter((file) => existsSync(join(here, file)) && !readFileSync(join(here, file)).equals(readFileSync(join(upstream, file))))
    .map((file) => ({ kind: 'changed', file })),
  ...files(here, { untracked: true }).filter((file) => !owned('constructive', file) && !kept.has(file)).map((file) => ({ kind: 'extra', file }))
];

if (check) {
  if (!changes.length) {
    console.log(`The registry source matches ${upstream}.`);
    process.exit(0);
  }
  for (const { kind, file } of changes) console.log(`${kind.padEnd(7)} ${file}`);
  console.error(
    `\nThe registry source differs from ${upstream} in ${changes.length} file(s). ` +
      'Make the change in constructive-db, then run node scripts/sync-registry.mjs <constructive-db checkout> here.'
  );
  process.exit(1);
}

// git can restore a tracked file a sync removes or replaces, but not an untracked one, so the sync stops before it
// changes anything. A missing file is only added, so it is not one of them.
const tracked = new Set(files(here, { untracked: false }));
const untracked = changes.filter(({ kind, file }) => kind !== 'missing' && !tracked.has(file)).map(({ file }) => file);
if (untracked.length) {
  fail(
    `The sync would remove or replace ${untracked.join(', ')}, which git does not track, so nothing was changed. ` +
      'Move those files out of src/, commit them, or add them to OWN in this script, then run it again.'
  );
}

for (const { kind, file } of changes) {
  if (kind === 'extra') rmSync(join(here, file));
  else {
    mkdirSync(dirname(join(here, file)), { recursive: true });
    copyFileSync(join(upstream, file), join(here, file));
  }
  console.log(`${kind === 'extra' ? 'removed' : 'copied '} ${file}`);
}
console.log(
  `\n${changes.length} file(s) synced. Build and test this package, then check the skills pages: ` +
    'ts-node src/codegen/generate-reference.ts --check --outdir <constructive-skills checkout>/.agents/skills'
);

function fail(message) {
  console.error(message);
  process.exit(2);
}

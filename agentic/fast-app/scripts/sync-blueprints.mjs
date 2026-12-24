#!/usr/bin/env node
// constructive-db owns the curated blueprints; this package ships a copy of the ones CURATED_BLUEPRINTS registers,
// because hosts apply them by slug. This script copies them from a constructive-db checkout into src/blueprints/
// (<slug>.json and curated-data.ts, which the code imports). With --check it changes nothing, lists each blueprint
// that differs, and exits 1 if one does.
//
//   node scripts/sync-blueprints.mjs [--check] <constructive-db checkout>
//
// Entity-type `agents` are stripped on the way in, as the desktop's copy of this script did ("the backend cannot
// construct them yet"; whether to keep stripping them is constructive-desktop#562). Everything else, access settings
// and file-processing nodes included, is copied as it is upstream.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The blueprints src/blueprints/curated.ts registers. Add a slug here and there together.
const SHIPPED = ['agent', 'agentic_crm', 'data_room', 'fundraise'];

const args = process.argv.slice(2);
const check = args.includes('--check');
const [checkout, ...extra] = args.filter((arg) => arg !== '--check');
if (!checkout || extra.length) fail('Usage: node scripts/sync-blueprints.mjs [--check] <constructive-db checkout>');

const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'blueprints');
const source = join(checkout, 'packages', 'blueprints', 'blueprints');
if (!existsSync(source)) fail(`${source} does not exist. Give the path of a constructive-db checkout.`);

const blueprints = SHIPPED.map((slug) => {
  const file = join(source, slug, 'blueprint.json');
  if (!existsSync(file)) fail(`constructive-db has no ${slug} blueprint at ${file}.`);
  const def = JSON.parse(readFileSync(file, 'utf8'));
  for (const entity of def.entity_types ?? []) delete entity.agents;
  def.tables ??= [];
  return { slug, json: `${JSON.stringify(def, null, 2)}\n`, def };
});

// curated-data.ts holds the same definitions as TypeScript, with non-ASCII characters escaped.
const ascii = (text) => text.replace(/[\u0080-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
const data =
  'import type { CuratedBlueprint } from "./curated";\n\n' +
  blueprints.map(({ slug, def }) => `export const ${slug}: CuratedBlueprint = ${ascii(JSON.stringify(def, null, 2))};\n`).join('');

const outputs = [
  ...blueprints.map(({ slug, json }) => ({ file: `${slug}.json`, text: json })),
  { file: 'curated-data.ts', text: data }
];
const changed = outputs.filter(({ file, text }) => !existsSync(join(target, file)) || readFileSync(join(target, file), 'utf8') !== text);

if (check) {
  if (!changed.length) {
    console.log(`The curated blueprints match ${source}.`);
    process.exit(0);
  }
  for (const { file } of changed) console.log(`changed ${file}`);
  console.error(
    `\nThe curated blueprints differ from ${source} in ${changed.length} file(s). ` +
      'Run node scripts/sync-blueprints.mjs <constructive-db checkout> here.'
  );
  process.exit(1);
}

let commit;
try {
  commit = execFileSync('git', ['-C', checkout, 'rev-parse', '--short=11', 'HEAD'], { encoding: 'utf8' }).trim();
} catch (err) {
  fail(`git could not read the commit of ${checkout} (${err.message.split('\n')[0]}). Give the path of a git checkout of constructive-db.`);
}
for (const { file, text } of outputs) writeFileSync(join(target, file), text);
writeFileSync(
  join(target, 'SOURCE.md'),
  `Synced from constructive-db \`packages/blueprints\` at \`${commit}\` by \`scripts/sync-blueprints.mjs\`; entity-type \`agents\` stripped (see the script). Do not edit by hand.\n`
);
console.log(`Synced ${SHIPPED.join(', ')} from constructive-db ${commit}: ${changed.length ? changed.map(({ file }) => file).join(', ') : 'no changes'}.`);

function fail(message) {
  console.error(message);
  process.exit(1);
}

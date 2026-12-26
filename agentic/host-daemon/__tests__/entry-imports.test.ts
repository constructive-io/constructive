import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(__dirname, '../src');

/** Packages an entry loads as soon as it is imported. */
function packagesOf(entry: string): string[] {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [path.join(SRC, entry)];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const [, spec] of source.matchAll(/^(?:import|export)\s(?!type\b)[^;]*?from '([^']+)';/gm)) {
      if (spec.startsWith('.')) queue.push(path.resolve(path.dirname(file), spec.replace(/\.js$/, '.ts')));
      else if (!spec.startsWith('node:')) packages.add(spec);
    }
  }
  return [...packages].sort();
}

test('core loads no agent SDK, no GraphQL and no run log', () => {
  expect(packagesOf('core.ts')).toEqual(['@constructive-db/machine-protocol', 'ws']);
});

test('the terminal module knows no chat, no engine and no agent', () => {
  const imports = [...fs.readFileSync(path.join(SRC, 'term.ts'), 'utf8').matchAll(/^(?:import|\}) [^;]*?'([^']+)';/gm)];
  expect(imports.map(([, spec]) => spec)).toEqual([
    'node:crypto',
    'node:http',
    '@constructive-db/machine-runner/terminal',
    './http-server.js',
  ]);
});

test('the drivers load no package at all', () => {
  expect(packagesOf('drivers/index.ts')).toEqual([]);
  expect(packagesOf('drivers/fallback-models.ts')).toEqual([]);
  expect(packagesOf('drivers/guard/code-rules.ts')).toEqual([]);
});

test('the walk sees a package when there is one', () => {
  expect(packagesOf('index.ts')).toEqual(expect.arrayContaining(['@agentic-kit/run-log']));
});

import fs from 'node:fs';
import path from 'node:path';

import { refuseNode } from '../src/node-version';

test.each([
  ['18.0.0', false],
  ['22.18.0', false],
  ['22.19.0', true],
  ['24.0.0', true],
])('Node.js %s', (version, works) => {
  const problem = refuseNode('>=22.19.0', version);
  if (works) expect(problem).toBeUndefined();
  else expect(problem).toContain(`Node.js 22.19 or newer is needed, this is ${version}`);
});

test('the check itself runs on Node.js 12', () => {
  for (const file of ['run.ts', 'node-version.ts']) {
    const code = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
    // 12 knows neither.
    expect(code).not.toMatch(/'node:|\?\?|\?\./);
  }
});

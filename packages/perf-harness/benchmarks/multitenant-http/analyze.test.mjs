import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('reconciles two drivers and preserves a refused cold attempt after a successful retry', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cnc-perf-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const trace = join(dir, 'server.log');
  const common = { format: 'cnc-perf-v1', instance: 'server', runId: 'r', at: 1 };
  const events = [{ ...common, event: 'sample', handlers: 0, rss: 100, heapUsed: 20 }];
  const files = [];
  for (const [client, attempts] of [
    ['a', [['hot', 200]]],
    [
      'b',
      [
        ['cold', 503],
        ['retry', 200],
      ],
    ],
  ]) {
    const samples = [];
    for (const [group, status] of attempts) {
      const request = { ...common, client, id: events.length, group, phase: 'impact-1' };
      events.push(
        { ...request, event: 'received' },
        { ...request, event: 'complete', durationMs: 5, status }
      );
      samples.push({ phase: request.phase, group, outcome: status === 503 ? 'unavailable' : 'ok', ms: 6 });
    }
    const file = join(dir, client + '.json');
    files.push(file);
    await writeFile(
      file,
      JSON.stringify({ config: { clientId: client, runId: 'r', levels: [] }, complete: true, samples })
    );
  }
  await writeFile(trace, events.map((e) => JSON.stringify(e)).join('\n'));
  const run = (clientFiles) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./analyze.mjs', import.meta.url)), 'r', trace, ...clientFiles],
      { encoding: 'utf8' }
    );
  const complete = run(files);
  assert.equal(complete.status, 0, complete.stderr);
  const report = JSON.parse(complete.stdout);
  assert.equal(report.received, 3);
  assert.equal(report.firstCold503Fraction, 1);
  assert.equal(report.eventualColdHttpSuccessFraction, 1);
  assert.equal(run([files[0]]).status, 1);
  assert.equal(run([]).status, 0);
});

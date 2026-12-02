import assert from 'node:assert/strict';
import { execFileSync, fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    repetitions: { type: 'string', default: '1' },
    'cpu-percent': { type: 'string', default: '50' },
    checkout: { type: 'string' },
    'rss-mib': { type: 'string' },
  },
});
const [configPath, scenario, outputPath] = positionals;
assert(
  configPath && outputPath && ['capacity', 'impact'].includes(scenario),
  'Usage: node local.mjs [--repetitions N] [--cpu-percent P] [--checkout ROOT] config.json capacity|impact NEW_OUTPUT_DIR'
);
const repetitions = Number(values.repetitions);
const cpuLimit = Number(values['cpu-percent']);
assert(
  Number.isSafeInteger(repetitions) &&
    repetitions > 0 &&
    Number.isFinite(cpuLimit) &&
    cpuLimit > 0 &&
    cpuLimit <= 100
);
const dir = fileURLToPath(new URL('.', import.meta.url));
const checkout = path.resolve(values.checkout ?? path.join(dir, '../../../..'));
const config = JSON.parse(await readFile(configPath, 'utf8'));
const output = path.resolve(outputPath);
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: checkout, encoding: 'utf8' }).trim();
const changes = execFileSync('git', ['status', '--short'], { cwd: checkout, encoding: 'utf8' });
await mkdir(output);
function totals() {
  let idle = 0,
    total = 0;
  for (const { times } of cpus()) {
    idle += times.idle;
    total += Object.values(times).reduce((a, b) => a + b, 0);
  }
  return { idle, total };
}
function busy(before, after) {
  return 100 * (1 - (after.idle - before.idle) / (after.total - before.total));
}

for (let i = 1; i <= repetitions; i++) {
  const runId = config.runId + '-' + scenario + '-' + i;
  assert(/^[a-zA-Z0-9_-]{1,64}$/.test(runId), 'runId plus scenario and repetition must fit 64 characters');
  const run = path.join(output, runId);
  await mkdir(run);
  let previous = totals();
  await sleep(1000);
  assert(busy(previous, totals()) < cpuLimit, 'Host already at CPU budget, retry this run later');
  const log = await open(path.join(run, 'server.log'), 'wx');
  const server = fork(path.join(dir, 'local-server.cjs'), [], {
    cwd: checkout,
    stdio: ['ignore', log.fd, log.fd, 'ipc'],
    env: { ...process.env, GRAPHQL_PERF_RUN_ID: runId },
  });
  const closed = once(server, 'exit');
  const abort = new AbortController();
  let client;
  let cpuOver = 0;
  const cpu = [];
  previous = totals();
  const monitor = setInterval(() => {
    const now = totals();
    const percent = busy(previous, now);
    previous = now;
    cpu.push({ at: Date.now(), percent });
    cpuOver = percent > cpuLimit ? cpuOver + 1 : 0;
    if (cpuOver >= 2 && !abort.signal.aborted) {
      abort.abort(Error('Host CPU exceeded budget in two consecutive one-second windows'));
      client?.kill('SIGTERM');
    }
  }, 1000);
  // A crashed server must also interrupt a client still sending load.
  closed.then(() => {
    if (client) {
      client.kill('SIGTERM');
      abort.abort(Error('Server exited during load'));
    }
  });
  try {
    const [port] = await Promise.race([
      once(server, 'message', { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30_000)]) }),
      closed.then(() => {
        throw Error('Server exited before readiness');
      }),
    ]);
    const localConfig = { ...config, runId, target: 'http://127.0.0.1:' + port + '/graphql' };
    const file = path.join(run, 'config.json');
    await writeFile(file, JSON.stringify(localConfig, null, 2));
    client = spawn(
      process.execPath,
      [path.join(dir, 'load.mjs'), file, scenario, path.join(run, 'client.json')],
      { stdio: 'inherit' }
    );
    const [status] = await once(client, 'exit');
    client = undefined;
    abort.signal.throwIfAborted();
    assert.equal(status, 0, 'Client workload failed, see client.json');
  } finally {
    clearInterval(monitor);
    if (server.connected) server.send('stop');
    const force = setTimeout(() => server.kill('SIGKILL'), 10_000).unref();
    const [code] = await closed;
    clearTimeout(force);
    await log.close();
    await writeFile(
      path.join(run, 'environment.json'),
      JSON.stringify(
        {
          revision,
          changes,
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          logicalCpus: cpus().length,
          cpuLimit,
          cpu,
          serverExit: code,
        },
        null,
        2
      )
    );
    assert.equal(code, 0, 'Server shutdown failed');
  }
  const summary = await open(path.join(run, 'summary.json'), 'wx');
  try {
    const args = values['rss-mib'] ? ['--rss-mib', values['rss-mib']] : [];
    const reporter = spawn(
      process.execPath,
      [
        path.join(dir, 'analyze.mjs'),
        ...args,
        runId,
        path.join(run, 'server.log'),
        path.join(run, 'client.json'),
      ],
      { stdio: ['ignore', summary.fd, 'inherit'] }
    );
    const [code] = await once(reporter, 'exit');
    assert.equal(code, 0, 'Trace reconciliation failed, see summary.json');
  } finally {
    await summary.close();
  }
}

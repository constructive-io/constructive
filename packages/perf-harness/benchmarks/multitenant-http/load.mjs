import assert from 'node:assert/strict';
import { open, readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const [configPath, scenario, reportPath] = process.argv.slice(2);
assert(
  configPath && reportPath && ['capacity', 'impact'].includes(scenario),
  'Usage: node load.mjs config.json capacity|impact client.json'
);
const config = JSON.parse(await readFile(configPath, 'utf8'));
const {
  target,
  tenants,
  query,
  runId,
  clientId,
  levels,
  hotCount,
  coldBatch,
  coldConcurrency,
  rps,
  durationMs,
  maxInFlight,
  timeoutMs,
} = config;
for (const label of [runId, clientId])
  assert(/^[a-zA-Z0-9_-]{1,64}$/.test(label) && typeof label === 'string');
function positive(value) {
  assert(Number.isSafeInteger(value) && value > 0, 'Expected a positive integer');
}
for (const n of [hotCount, coldBatch, coldConcurrency, rps, durationMs, maxInFlight, timeoutMs]) positive(n);
assert(typeof query === 'string' && query.length > 0);
assert(Array.isArray(tenants) && tenants.length > hotCount);
assert(new Set(tenants.map((t) => t.host)).size === tenants.length, 'Duplicate tenant host');
for (const t of tenants)
  assert(typeof t.host === 'string' && /^[a-z0-9.-]+$/i.test(t.host) && t.expectedData);
assert(Array.isArray(levels) && levels.length);
levels.forEach((n, i) => {
  positive(n);
  assert(n <= tenants.length && (!i || n > levels[i - 1]));
});
const url = new URL(target);
assert(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password);
const transport = url.protocol === 'https:' ? https : http;
const payload = JSON.stringify({ query });
const samples = [];
const missed = {};
const output = await open(reportPath, 'wx');
let unexpected = 0;

async function post(tenant, phase, group) {
  const started = performance.now();
  const sample = { at: Date.now(), phase, group, host: tenant.host };
  try {
    const response = await new Promise((resolve, reject) => {
      const request = transport.request(
        url,
        {
          method: 'POST',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            host: tenant.host,
            'content-type': 'application/json',
            'x-cperf-run': runId,
            'x-cperf-client': clientId,
            'x-cperf-phase': phase,
            'x-cperf-group': group,
          },
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('error', reject);
          res.on('end', () => resolve({ status: res.statusCode, retry: res.headers['retry-after'], body }));
        }
      );
      request.on('error', reject);
      request.end(payload);
    });
    sample.status = response.status;
    if (response.status === 503) {
      sample.outcome = 'unavailable';
      const retrySeconds = Number(response.retry);
      sample.retryMs = Number.isFinite(retrySeconds) && retrySeconds >= 0 ? retrySeconds * 1000 : null;
    } else if (response.status === 200) {
      const result = JSON.parse(response.body);
      sample.outcome =
        !result.errors?.length && isDeepStrictEqual(result.data, tenant.expectedData) ? 'ok' : 'invalid-data';
    } else {
      sample.outcome = 'http-error';
    }
  } catch (error) {
    sample.outcome = error.name === 'AbortError' ? 'timeout' : 'transport-or-decode-error';
    sample.error = error.code ?? error.name;
  }
  sample.ms = performance.now() - started;
  samples.push(sample);
  if (sample.outcome !== 'ok' && sample.outcome !== 'unavailable') unexpected++;
  return sample;
}

async function requireOk(tenant, phase, group) {
  const result = await post(tenant, phase, group);
  assert.equal(result.outcome, 'ok', phase + ' failed for ' + tenant.host + ' (' + result.outcome + ')');
}

// Open-loop offered load. Late or over-capacity sends are counted instead of being replayed as a burst.
async function traffic(active, phase, group, keepRunning = () => false) {
  const pending = new Set();
  const start = performance.now();
  const period = 1000 / rps;
  let slot = 0;
  missed[phase] = 0;
  while (performance.now() < start + durationMs || keepRunning()) {
    const nowSlot = Math.floor((performance.now() - start) / period);
    if (nowSlot > slot) {
      missed[phase] += nowSlot - slot;
      slot = nowSlot;
    }
    if (pending.size < maxInFlight) {
      const job = post(active[slot % active.length], phase, group);
      pending.add(job);
      job.then(() => pending.delete(job));
    } else missed[phase]++;
    slot++;
    await sleep(Math.max(0, start + slot * period - performance.now()));
  }
  await Promise.all(pending);
}

async function capacity() {
  let previous = 0;
  for (const level of levels) {
    const phase = 'capacity-' + level;
    const active = tenants.slice(0, level);
    for (const tenant of active.slice(previous)) await requireOk(tenant, phase + '-load', 'load');
    await traffic(active, phase, 'steady');
    await requireOk(active.at(-1), phase, 'checkpoint');
    previous = level;
  }
  for (const tenant of tenants.slice(0, levels[0])) await requireOk(tenant, 'revisit', 'revisit');
}

async function impact() {
  const hot = tenants.slice(0, hotCount);
  for (const tenant of hot) await requireOk(tenant, 'warmup', 'load');
  await traffic(hot, 'baseline', 'hot');
  for (let i = hotCount; i < tenants.length; i += coldBatch) {
    const phase = 'impact-' + (1 + Math.floor((i - hotCount) / coldBatch));
    const batch = tenants.slice(i, i + coldBatch);
    let injecting = true;
    const steady = traffic(hot, phase, 'hot', () => injecting);
    let next = 0;
    async function inject() {
      while (next < batch.length) {
        const tenant = batch[next++];
        const first = await post(tenant, phase, 'cold');
        if (first.status === 503 && first.retryMs !== null && first.retryMs <= timeoutMs) {
          await sleep(first.retryMs);
          await post(tenant, phase, 'retry');
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(coldConcurrency, batch.length) }, inject));
    } finally {
      injecting = false;
      await steady;
    }
  }
}

let complete = false;
try {
  if (config.startAt) {
    const delay = Date.parse(config.startAt) - Date.now();
    assert(Number.isFinite(delay) && delay >= 0, 'startAt must be in the future');
    await sleep(delay);
  }
  await (scenario === 'capacity' ? capacity() : impact());
  complete = true;
} finally {
  await output.writeFile(JSON.stringify({ config, scenario, complete, unexpected, missed, samples }) + '\n');
  await output.close();
}
if (unexpected) process.exitCode = 1;

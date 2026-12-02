// One server process per report. Several drivers may contribute to the same run.
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'rss-mib': { type: 'string' } },
});
const [runId, log, ...clientFiles] = positionals;
assert(runId && log, 'Usage: node analyze.mjs [--rss-mib N] RUN_ID server.log [client.json ...]');
const budget = values['rss-mib'] === undefined ? null : Number(values['rss-mib']);
assert(budget === null || (Number.isFinite(budget) && budget > 0));
const groups = new Map();
const windows = new Map();
const received = new Set();
const finished = new Set();
const samples = [];
const phases = new Map();
const serverReceipts = new Map();
const instances = new Set();
const diagnostics = [];

function distribution(numbers) {
  if (!numbers.length) return null;
  numbers.sort((a, b) => a - b);
  const percentile = (p) => numbers[Math.ceil(p * numbers.length) - 1];
  return { count: numbers.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) };
}

function counters(map, key) {
  if (!map.has(key))
    map.set(key, {
      received: 0,
      completed: 0,
      aborted: 0,
      status503: 0,
      httpErrors: 0,
      latency: [],
      successLatency: [],
      queue: [],
      builds: [],
      failedBuilds: 0,
      refusedSlots: 0,
    });
  return map.get(key);
}

for await (const line of createInterface({ input: createReadStream(log), crlfDelay: Infinity })) {
  if (!line.startsWith('{"format":"cnc-perf-v1",')) continue;
  const e = JSON.parse(line);
  if (e.runId !== runId) continue;
  instances.add(e.instance);
  if (e.event === 'sample') {
    samples.push(e);
    continue;
  }
  if (e.event === 'lost') {
    diagnostics.push('Server trace dropped ' + e.count + ' events');
    continue;
  }
  if (e.event === 'received') serverReceipts.set(e.client, (serverReceipts.get(e.client) ?? 0) + 1);
  const phase = phases.get(e.phase) ?? { start: e.at, end: e.at, checkpoints: [] };
  phase.start = Math.min(phase.start, e.at);
  phase.end = Math.max(phase.end, e.at);
  phases.set(e.phase, phase);
  const key = e.phase + '/' + e.group;
  const window = Math.floor(e.at / 1000) * 1000;
  if (e.event === 'received' || e.event === 'complete') {
    const ids = e.event === 'received' ? received : finished;
    assert(!ids.has(e.id), 'Duplicate request event');
    ids.add(e.id);
  }
  if (e.event === 'complete' && e.group === 'checkpoint' && e.status === 200) phase.checkpoints.push(e);
  for (const group of [counters(groups, key), counters(windows, window + '/' + key)]) {
    switch (e.event) {
    case 'received':
      group.received++;
      break;
    case 'complete':
      if (e.aborted) {
        group.aborted++;
        break;
      }
      group.completed++;
      group.latency.push(e.durationMs);
      if (e.status >= 200 && e.status < 300) group.successLatency.push(e.durationMs);
      if (e.status === 503) group.status503++;
      if (e.status >= 400) group.httpErrors++;
      break;
    case 'slot':
      group.queue.push(e.queuedMs);
      if (!e.granted) group.refusedSlots++;
      break;
    case 'build':
      group.builds.push(e.durationMs);
      if (!e.ok) group.failedBuilds++;
      break;
    default:
      throw Error('Unknown trace event ' + e.event);
    }
  }
}
assert(
  instances.size === 1 && received.size && samples.length,
  'Expected one traced server with samples and matching requests'
);
if (finished.size !== received.size || [...finished].some((id) => !received.has(id)))
  diagnostics.push('Unmatched request events');

function summarize(map) {
  return Object.fromEntries(
    Array.from(map, ([key, group]) => {
      const { latency, successLatency, builds, queue, ...counts } = group;
      return [
        key,
        {
          ...counts,
          http2xx: successLatency.length,
          httpMs: distribution(latency),
          httpSuccessMs: distribution(successLatency),
          buildMs: distribution(builds),
          slotWaitMs: distribution(queue),
        },
      ];
    })
  );
}
const clientResults = {};
const seenClients = new Set();
const capacityHosts = new Map();
for (const file of clientFiles) {
  const c = JSON.parse(await readFile(file, 'utf8'));
  const client = c.config.clientId;
  assert.equal(c.config.runId, runId);
  assert(!seenClients.has(client), 'Duplicate client report');
  seenClients.add(client);
  if (!c.complete || c.unexpected)
    diagnostics.push(client + ' reported an incomplete run or unexpected responses');
  for (const level of c.config.levels) {
    const phase = 'capacity-' + level;
    const hosts = capacityHosts.get(phase) ?? new Set();
    c.config.tenants.slice(0, level).forEach((t) => hosts.add(t.host));
    capacityHosts.set(phase, hosts);
  }
  const clientGroups = new Map();
  for (const s of c.samples) {
    const key = s.phase + '/' + s.group;
    const value = clientGroups.get(key) ?? { outcomes: {}, ms: [] };
    value.outcomes[s.outcome] = (value.outcomes[s.outcome] ?? 0) + 1;
    value.ms.push(s.ms);
    clientGroups.set(key, value);
  }
  clientResults[client] = {
    sent: c.samples.length,
    missed: c.missed,
    groups: Object.fromEntries(
      Array.from(clientGroups, ([k, g]) => [k, { outcomes: g.outcomes, ms: distribution(g.ms) }])
    ),
  };
}
const clientSent = Object.values(clientResults).reduce((sum, c) => sum + c.sent, 0);
if (
  clientFiles.length &&
  (clientSent !== received.size || [...serverReceipts].some(([c, count]) => clientResults[c]?.sent !== count))
) {
  diagnostics.push('Client send totals or client IDs differ from server receipts');
}
const byGroup = summarize(groups);
const memory = [];
const baseline = samples[0];
for (const [phase, p] of phases) {
  const points = samples.filter((s) => s.at >= p.start && s.at <= p.end).concat(p.checkpoints);
  if (!points.length) continue;
  const peakRss = points.reduce((max, s) => Math.max(max, s.rss), 0);
  const end = points.reduce((latest, s) => (s.at >= latest.at ? s : latest));
  memory.push({
    phase,
    sampledPeakRss: peakRss,
    rss: end.rss,
    heapUsed: end.heapUsed,
    handlers: end.handlers,
    rssDelta: end.rss - baseline.rss,
    heapDelta: end.heapUsed - baseline.heapUsed,
    cacheMax: end.cacheMax,
    cacheBudgetBytes: end.cacheBudgetBytes,
    cacheHeapBytes: end.cacheHeapBytes,
  });
}
const fits = memory.filter((m) => {
  const level = /^capacity-(\d+)$/.exec(m.phase);
  if (!level) return false;
  const requested = capacityHosts.get(m.phase)?.size ?? Number(level[1]);
  const steady = byGroup[m.phase + '/steady'];
  return (
    steady?.completed >= requested &&
    steady.aborted === 0 &&
    m.handlers === requested &&
    phases.get(m.phase).checkpoints.length > 0 &&
    (serverReceipts.size === 1 || clientFiles.length > 0) &&
    !steady.buildMs &&
    !steady.httpErrors &&
    budget !== null &&
    m.sampledPeakRss <= budget * 2 ** 20
  );
});
const cold = Object.entries(byGroup).filter(([k]) => k.endsWith('/cold'));
const firsts = cold.reduce((sum, [, g]) => sum + g.received, 0);
const refusals = cold.reduce((sum, [, g]) => sum + g.status503, 0);
const retries = Object.entries(byGroup).filter(([k]) => k.endsWith('/retry'));
const retryCount = retries.reduce((sum, [, g]) => sum + g.received, 0);
const retryOk = retries.reduce((sum, [, g]) => sum + (g.httpSuccessMs?.count ?? 0), 0);
const coldOk = cold.reduce((sum, [, g]) => sum + (g.httpSuccessMs?.count ?? 0), 0);
const baseP99 = byGroup['baseline/hot']?.httpSuccessMs?.p99;
const hotP99DeltaMs = Object.fromEntries(
  Object.entries(byGroup)
    .filter(
      ([k, g]) => k.startsWith('impact-') && k.endsWith('/hot') && g.httpSuccessMs && baseP99 !== undefined
    )
    .map(([k, g]) => [k, g.httpSuccessMs.p99 - baseP99])
);
console.log(
  JSON.stringify(
    {
      runId,
      instance: [...instances][0],
      received: received.size,
      diagnostics,
      clientSent: clientFiles.length ? clientSent : null,
      initialMemory: baseline,
      groups: byGroup,
      memory,
      rssBudgetMiB: budget,
      highestObservedResidentTenants:
        fits.length && !diagnostics.length ? Math.max(...fits.map((m) => m.handlers)) : null,
      retryHttpSuccessFraction: retryCount ? retryOk / retryCount : null,
      eventualColdHttpSuccessFraction: firsts ? (coldOk + retryOk) / firsts : null,
      firstCold503Fraction: firsts ? refusals / firsts : null,
      hotP99DeltaMs,
      clients: clientResults,
      windows: summarize(windows),
    },
    null,
    2
  )
);
if (diagnostics.length) process.exitCode = 1;

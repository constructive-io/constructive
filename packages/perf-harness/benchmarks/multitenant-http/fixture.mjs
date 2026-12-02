import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getConnections, seed } from 'pgsql-test';

const [file, countArg = '6'] = process.argv.slice(2);
const count = Number(countArg);
assert(
  file && Number.isSafeInteger(count) && count >= 2,
  'Usage: node fixture.mjs config.json [tenantCount >= 2]'
);
assert(!process.env.TEST_DB, 'Fixture needs its own temporary pgsql-test database');
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const sql = await readFile(new URL('tenants.sql', import.meta.url), 'utf8');
const { pg, teardown } = await getConnections({}, [
  seed.pgpm(root),
  seed.sqlfile([path.join(root, '__fixtures__/seed/scoped/test-data.sql')]),
  seed.fn(async ({ pg }) => {
    await pg.query(sql.replace('TENANT_COUNT', String(count)));
  }),
]);
try {
  const config = {
    target: 'http://127.0.0.1:56432/graphql',
    runId: 'local',
    clientId: 'driver1',
    query: '{ markers(first: 1) { nodes { tenant } } }',
    tenants: Array.from({ length: count }, (_, i) => {
      const host = 'tenant-' + (i + 1) + '.perf.test';
      return { host, expectedData: { markers: { nodes: [{ tenant: host }] } } };
    }),
    levels: [...new Set([1, Math.min(3, count), count])],
    hotCount: 1,
    coldBatch: 3,
    coldConcurrency: 3,
    rps: 4,
    durationMs: 5000,
    maxInFlight: 2,
    timeoutMs: 10000,
  };
  await writeFile(file, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' });
  console.log('PGDATABASE=' + pg.config.database);
  console.log('Fixture ready. Stop the server, then interrupt this process to release its database.');
  await new Promise((resolve) => {
    const timer = setInterval(() => {}, 60_000);
    const stop = () => {
      clearInterval(timer);
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
} finally {
  await teardown();
}

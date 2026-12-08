import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import pgLib from 'pg';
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
// The server connects as its own login, as in production and server-test:
// NOBYPASSRLS and a member of the request roles only, never of administrator.
const login = 'cperf_' + randomBytes(6).toString('hex');
const password = randomBytes(18).toString('hex');
try {
  await pg.query(
    `CREATE ROLE "${login}" LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${password}' IN ROLE anonymous, authenticated`
  );
  await pg.query(`GRANT CONNECT ON DATABASE "${pg.config.database}" TO "${login}"`);
  await pg.query(`DO $grant$
    DECLARE s text;
    BEGIN
      FOR s IN
        SELECT nspname FROM pg_namespace
        WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'
      LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', s, '${login}');
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I', s, '${login}');
        EXECUTE format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %I TO %I', s, '${login}');
      END LOOP;
    END
  $grant$`);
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
  // Server credentials stay out of the driver configuration.
  await writeFile(
    path.join(path.dirname(file), 'server.env'),
    `PGDATABASE=${pg.config.database}\nPGUSER=${login}\nPGPASSWORD=${password}\n`,
    { flag: 'wx', mode: 0o600 }
  );
  console.log('PGDATABASE=' + pg.config.database);
  console.log('Server login written to ' + path.join(path.dirname(file), 'server.env'));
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
  // A role outlives the dropped database; remove it with the administrator connection.
  const admin = new pgLib.Client({ database: 'postgres' });
  await admin.connect();
  try {
    await admin.query(`DROP ROLE IF EXISTS "${login}"`);
  } finally {
    await admin.end();
  }
}

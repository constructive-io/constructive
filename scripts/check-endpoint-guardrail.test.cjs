const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

function fixture(t, files) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'endpoint-guardrail-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd });
  for (const [file, source] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), source);
  }
  execFileSync('git', ['add', '-f', '--', ...Object.keys(files)], { cwd });
  return spawnSync(process.execPath, [path.join(__dirname, 'check-endpoint-guardrail.cjs')], {
    cwd,
    encoding: 'utf8'
  });
}

test('rejects hostname construction, path rewriting and public endpoint variables', (t) => {
  const result = fixture(t, {
    'consumer.ts': [
      'const app = `http://api-${database}.example.test`;',
      "const auth = 'auth-' + database;",
      'const admin = `admin-${database}`;',
      "const storage = 'storage-'.concat(database);",
      'const endpoint = `${url}/graphql`;',
      "const endpoint2 = url + '/graphql';",
      "url.pathname = '/graphql';",
      "const endpoint3 = new URL('/graphql', base);",
      'const endpoint4 = process.env.NEXT_PUBLIC_GRAPHQL_ENDPOINT;',
      'const endpoint5 = import.meta.env.VITE_APP_ENDPOINT;'
    ].join('\n'),
    '.env.example': 'VITE_API_ENDPOINT=https://api.example.test\n'
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /\.env\.example:1: Do not use public endpoint/);
  for (const line of [1, 2, 3, 4]) {
    assert.ok(result.stderr.includes('consumer.ts:' + line + ': Do not construct API hostnames'));
  }
  for (const line of [5, 6, 7, 8]) {
    assert.ok(result.stderr.includes('consumer.ts:' + line + ': Do not append or assign /graphql'));
  }
  for (const line of [9, 10]) {
    assert.ok(result.stderr.includes('consumer.ts:' + line + ': Do not use public endpoint'));
  }
});

test('allows supplied endpoints, route declarations and local test listeners', (t) => {
  const result = fixture(t, {
    'client.ts': [
      'const url = published.serviceUrl;',
      "app.post('/graphql', handler);",
      "const mount = '/graphql';",
      "if (url.pathname === '/graphql') handler();",
      "const other = base + '/graphql-schema';"
    ].join('\n'),
    'graphql/dev-server/src/server.ts': 'const config = { graphqlUrl: `http://${host}:${actualPort}/graphql` };',
    'packages/cli/__tests__/local.test.ts': 'const endpoint = `http://127.0.0.1:${port}/graphql`;',
    'dist/client.js': 'process.env.NEXT_PUBLIC_API_ENDPOINT',
    'node_modules/example/client.js': 'process.env.NEXT_PUBLIC_API_ENDPOINT',
    '__snapshots__/client.ts.snap': 'process.env.NEXT_PUBLIC_API_ENDPOINT',
    'pnpm-lock.yaml': 'process.env.NEXT_PUBLIC_API_ENDPOINT',
    'scripts/check-endpoint-guardrail.test.cjs': 'process.env.NEXT_PUBLIC_API_ENDPOINT'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /Endpoint guardrail passed \(3 source files scanned\)/);
});

test('listener and test exceptions do not exempt nearby client code', (t) => {
  const result = fixture(t, {
    'graphql/dev-server/src/server.ts': [
      'const config = { graphqlUrl: `http://${host}:${actualPort}/graphql` };',
      'const client = `${published}/graphql`;'
    ].join('\n'),
    'packages/cli/__tests__/client.test.ts': "const client = published + '/graphql';"
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /graphql\/dev-server\/src\/server\.ts:2: Do not append or assign/);
  assert.match(result.stderr, /packages\/cli\/__tests__\/client\.test\.ts:1: Do not append or assign/);
});

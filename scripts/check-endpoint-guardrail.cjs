#!/usr/bin/env node
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const RULES = [
  {
    message: 'Do not construct API hostnames from plane prefixes; use the published URL.',
    pattern: /(?<![\w-])(?:api|auth|admin|storage)-(?:\$\{|['"\x60]\s*(?:\+|\.concat\s*\())/g
  },
  {
    message: 'Do not append or assign /graphql to an endpoint; use the published URL unchanged.',
    pattern: /}(?=\/graphql(?=[/?#\x60]))|(?:\+=?|\bnew\s+URL\s*\(|\.concat\s*\(|\.pathname\s*=(?!=)|\[\s*['"]pathname['"]\s*\]\s*=(?!=))\s*['"\x60]\/graphql(?=[/?#'"\x60])/g
  },
  {
    message: 'Do not use public endpoint environment variables; load the runtime EndpointContext.',
    pattern: /\b(?:NEXT_PUBLIC|VITE)_[A-Z0-9_]*ENDPOINT\b/g
  }
];

const SOURCE = /\.(?:[cm]?[jt]sx?|json|ya?ml|sh|bash|py|html|sql|vue|svelte|toml|ini|conf|graphql)$|(?:^|\/)(?:\.env(?:\.[^/]+)?|Dockerfile(?:\.[^/]+)?)$/i;
const EXCLUDED = /(?:^|\/)(?:node_modules|dist|\.git|__snapshots__)(?:\/|$)|(?:^|\/)(?:[^/]*\.snap|[^/]*\.lock|[^/]*-lock\.[^/]+)$/;
const SELF = new Set(['scripts/check-endpoint-guardrail.cjs', 'scripts/check-endpoint-guardrail.test.cjs']);

// These helpers return the URLs of servers they start, not a remote API URL.
const LISTENER_URLS = new Map([
  ['graphql/dev-server/src/server.ts', /graphqlUrl: \x60http:\/\/\$\{host\}:\$\{actualPort$/],
  ['graphql/playwright-test/src/server.ts', /graphqlUrl: \x60http:\/\/\$\{host\}:\$\{actualPort$/],
  ['graphql/server-test/src/server.ts', /graphqlUrl: \x60http:\/\/\$\{host\}:\$\{actualPort$/],
  ['graphile/graphile-realtime-test/src/ws-server.ts', /\x60ws:\/\/127\.0\.0\.1:\$\{addr\.port$/]
]);

// These fixtures use a variable host alias or path to dispatch to mock planes.
const MOCK_URLS = new Map([
  ['agentic/db-tools/__tests__/fake-backend.ts', /\x60http:\/\/\$\{host\}:\$\{port$/],
  ['agentic/db-tools/__tests__/graphql-http.test.ts', /\x60http:\/\/\$\{host\}:\$\{server\.port$/],
  ['agentic/session/__tests__/app-session.test.ts', /\x60http:\/\/\$\{plane\}\.localhost:\$\{port$/],
  ['graphql/server/src/middleware/__tests__/graphile-graphiql.test.ts', /\x60\$\{prodServer\.baseUrl$/],
  ['packages/cli/__tests__/api.test.ts', /\x60(?:http:\/\/\$\{host\}\.localhost:\$\{port|\$\{base\}\/\$\{plane)$/],
  ['packages/cli/__tests__/app.test.ts', /\x60http:\/\/\$\{plane\}\.localhost:\$\{port$/],
  ['packages/cli/__tests__/cli.test.ts', /(?:\x60http:\/\/\$\{host\}:\$\{\(server\.address\(\) as AddressInfo\)\.port|\bapi\.replace\('\/graphql', \x60\/\$\{plane)$/]
]);

function isLocalRoute(file, source, match) {
  if (file === 'graphql/server-test/__tests__/tenant-storage-host.integration.test.ts' &&
      match[0] === 'storage-${' && source.startsWith('TESS_DATABASE_ID}.test.constructive.io', match.index + match[0].length)) {
    return true;
  }
  if (match[0] !== '}') return false;
  const before = source.slice(source.lastIndexOf('\n', match.index) + 1, match.index);
  if (LISTENER_URLS.get(file)?.test(before) || MOCK_URLS.get(file)?.test(before)) return true;
  // Test fixtures can assemble URLs for their own loopback listeners.
  return /(?:^|\/)(?:__tests__|test-utils)\//.test(file) &&
    /\x60http:\/\/(?:127(?:\.\d{1,3}){3}|(?:[\w-]+\.)*localhost):(?:\$\{[^}\x60]*|\d+\$\{[^}\x60]*|\d+\/\$\{[^}\x60]*)$/.test(before);
}

function check(root) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024
  });
  let scanned = 0;
  const findings = [];
  for (const file of new Set(files.split('\0'))) {
    if (!SOURCE.test(file) || EXCLUDED.test(file) || SELF.has(file)) continue;
    const absolute = path.join(root, file);
    if (!fs.lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) continue;
    const source = fs.readFileSync(absolute, 'utf8');
    scanned++;
    for (const { pattern, message } of RULES) {
      for (const match of source.matchAll(pattern)) {
        if (isLocalRoute(file, source, match)) continue;
        const line = source.slice(0, match.index).split('\n').length;
        findings.push({ file, line, message });
      }
    }
  }
  if (scanned === 0) throw new Error('No source files found to check.');
  return { scanned, findings };
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const { scanned, findings } = check(root);
for (const { file, line, message } of findings) {
  console.error([file, line, ' ' + message].join(':'));
}
if (findings.length) {
  process.exitCode = 1;
} else {
  console.log('Endpoint guardrail passed (' + scanned + ' source files scanned).');
}

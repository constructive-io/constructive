import { readFile } from 'node:fs/promises';
import { createServer, ServerResponse } from 'node:http';
import { join } from 'node:path';

import {
  compileNeighborhood,
  InvalidNeighborhoodError,
  NeighborhoodRow,
  toJsonLd,
  WORKS_FOR,
} from '@constructive-io/semantic-graph';
import { Pool } from 'pg';
import { withPgClient } from 'pg-query-context';

const actors = new Set(['member', 'lead', 'guest']);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/demo.js', ['demo.js', 'text/javascript; charset=utf-8']],
]);
const publicDir = join(__dirname, '..', 'public');
const pool = new Pool({ max: 5, connectionTimeoutMillis: 3000 });

function sendJson(response: ServerResponse, status: number, data: unknown, type = 'application/json') {
  response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
  response.end(JSON.stringify(data));
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'");
  try {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendJson(response, 405, { error: 'Only GET is supported.' });
    }

    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost');
    const asset = assets.get(pathname);
    if (asset) {
      const content = await readFile(join(publicDir, asset[0]));
      response.writeHead(200, { 'Content-Type': asset[1] });
      response.end(content);
      return;
    }
    if (pathname !== '/api/graph') return sendJson(response, 404, { error: 'Not found.' });

    const actor = searchParams.get('actor') ?? '';
    if (!actors.has(actor)) return sendJson(response, 400, { error: 'Choose a known demo viewer.' });
    const depth = searchParams.get('depth') ?? '2';
    const query = compileNeighborhood({
      root: searchParams.get('root') ?? '',
      predicate: searchParams.get('predicate') ?? WORKS_FOR,
      direction: searchParams.get('direction') ?? 'both',
      depth: /^\d$/.test(depth) ? Number(depth) : NaN,
    });

    const rows = await withPgClient(pool, {
      role: 'authenticated',
      'semantic_crm.actor': actor,
      statement_timeout: '1500ms',
    }, async client => (await client.query<NeighborhoodRow>(query)).rows);

    if (rows.length === 0) return sendJson(response, 404, { error: 'No visible resource at that IRI.' });
    response.setHeader('X-Graph-Truncated', String(rows[0].truncated));
    return sendJson(response, 200, toJsonLd(rows), 'application/ld+json');
  } catch (error) {
    if (error instanceof InvalidNeighborhoodError) return sendJson(response, 400, { error: error.message });
    console.error('Semantic graph request failed:', error instanceof Error ? error.name : 'Unknown error');
    return sendJson(response, 500, { error: 'The graph could not be read.' });
  }
});

async function start() {
  const result = await pool.query<{ safe: boolean }>(`
    SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb)
      AND pg_has_role(session_user, 'authenticated', 'MEMBER')
      AND NOT pg_has_role(session_user, n.nspowner, 'MEMBER') AS safe
    FROM pg_roles AS r
    CROSS JOIN pg_namespace AS n
    WHERE r.rolname = session_user AND n.nspname = 'semantic_crm'
  `);
  if (!result.rows[0]?.safe) {
    throw new Error('Use a dedicated non-admin preview login with the authenticated role after deploying the module.');
  }
  const port = 4173;
  server.listen(port, '0.0.0.0', () => console.log(`Semantic graph demo listening on port ${port}`));
}

start().catch(async error => {
  console.error(error instanceof Error ? error.message : 'Cannot start the graph demo.');
  await pool.end();
  process.exitCode = 1;
});

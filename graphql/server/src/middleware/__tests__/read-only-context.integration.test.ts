/**
 * A read_only credential's request lane (`req.constructive.withPgClient`) is
 * read-only, while the usage and inference-log rows the server writes for the
 * request through the billing client are its own bookkeeping and must persist.
 * Runs against PostgreSQL: the billing client swallows its write errors, so
 * only the stored rows show whether the bookkeeping went through.
 */
import type {
  ApiStructure,
  BillingConfig,
  InferenceLogConfig,
  InferenceLogEntry,
  LoaderRegistry
} from '@constructive-io/express-context';
import { buildContext } from '@constructive-io/express-context';
import { randomUUID } from 'crypto';
import type { Request } from 'express';
import { teardownPgPools } from 'pg-cache';
import { getConnections, PgTestClient } from 'pgsql-test';

const USER_ID = 'bbbbbbbb-0000-4000-8000-000000000031';

const billing: BillingConfig = {
  publicSchema: 'bookkeeping',
  privateSchema: 'bookkeeping',
  recordUsageFunction: 'record_usage',
  checkBillingQuotaFunction: 'check_billing_quota'
};
const inferenceLog: InferenceLogConfig = { schema: 'bookkeeping', tableName: 'inference_log' };
const loaders = {
  resolve: async (name: string) => (name === 'billing' ? billing : name === 'inferenceLog' ? inferenceLog : undefined)
} as unknown as LoaderRegistry;

const SCHEMA_SQL = `
  CREATE SCHEMA bookkeeping;
  CREATE TABLE bookkeeping.notes (body text NOT NULL);
  CREATE TABLE bookkeeping.usage (meter text, entity_id uuid, amount int, metadata jsonb);
  CREATE TABLE bookkeeping.inference_log (
    entity_id uuid, actor_id uuid, model text, provider text, service text, operation text,
    input_tokens int, output_tokens int, total_tokens int, latency_ms int, status text,
    cache_read_tokens int, cache_write_tokens int, rag_enabled boolean, chunks_retrieved int,
    embedding_model text, embedding_latency_ms int, error_type text, raw_usage jsonb
  );
  CREATE FUNCTION bookkeeping.record_usage(meter text, entity uuid, amount int, metadata jsonb)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO bookkeeping.usage VALUES (meter, entity, amount, metadata) $$;
  CREATE FUNCTION bookkeeping.check_billing_quota(meter text, entity uuid, amount int)
    RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
  GRANT USAGE ON SCHEMA bookkeeping TO authenticated;
  GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA bookkeeping TO authenticated;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA bookkeeping TO authenticated;
`;

const inference = (entityId: string): InferenceLogEntry => ({
  entityId,
  actorId: USER_ID,
  model: 'nomic-embed-text',
  provider: 'ollama',
  service: 'agentic',
  operation: 'embed',
  inputTokens: 3,
  outputTokens: 0,
  totalTokens: 3,
  latencyMs: 5,
  status: 'success'
});

describe('express-context lanes for a read_only credential (PostgreSQL)', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let teardown: () => Promise<void>;
  let api: ApiStructure;

  beforeAll(async () => {
    let manager: Awaited<ReturnType<typeof getConnections>>['manager'];
    ({ pg, db, teardown, manager } = await getConnections({}, []));
    await pg.query(SCHEMA_SQL);
    api = {
      apiId: randomUUID(),
      databaseId: randomUUID(),
      tenantPool: manager.getPool(pg.config),
      roleName: 'authenticated',
      anonRole: 'anonymous',
      schema: ['bookkeeping'],
      domains: [],
      isPublic: true
    } as unknown as ApiStructure;
  });

  // buildContext opens the routing pool itself (through pg-cache); the stubbed
  // loaders never use it, but it is closed before the database is dropped.
  afterAll(async () => {
    await teardownPgPools();
    await teardown();
  });

  // The lanes write through their own pool and commit, so these savepoints
  // isolate only the test clients; the assertions read committed rows.
  beforeEach(async () => {
    await pg.beforeEach();
    await db.beforeEach();
  });

  afterEach(async () => {
    await db.afterEach();
    await pg.afterEach();
  });

  const contextFor = (accessLevel: string, entityId: string) =>
    buildContext(
      {
        api,
        token: { user_id: USER_ID, entity_id: entityId, access_level: accessLevel },
        requestId: randomUUID()
      } as unknown as Request,
      { loaders, pg: pg.config }
    )!;

  const writeNote = (ctx: ReturnType<typeof contextFor>, body: string) =>
    ctx.withPgClient((client): Promise<unknown> => client.query('INSERT INTO bookkeeping.notes (body) VALUES ($1)', [body]));

  const rows = async (sql: string, params: unknown[]) => (await pg.query(sql, params)).rows;

  it('refuses the request lane\'s write, persists usage and the inference log, and stays read-only', async () => {
    const entityId = randomUUID();
    const ctx = contextFor('read_only', entityId);

    await expect(writeNote(ctx, 'before')).rejects.toMatchObject({ code: '25006' });

    const client = await ctx.useBilling();
    expect(await client!.checkQuota('nomic-embed-text')).toBe(true);
    await client!.recordUsage('nomic-embed-text', 3, { source: 'embed' });
    await client!.logInference(inference(entityId));

    await expect(writeNote(ctx, 'after')).rejects.toMatchObject({ code: '25006' });

    expect(await rows('SELECT meter, amount, metadata FROM bookkeeping.usage WHERE entity_id = $1', [entityId])).toEqual([
      { meter: 'nomic-embed-text', amount: 3, metadata: { source: 'embed' } }
    ]);
    expect(await rows('SELECT actor_id, operation, total_tokens FROM bookkeeping.inference_log WHERE entity_id = $1', [entityId])).toEqual([
      { actor_id: USER_ID, operation: 'embed', total_tokens: 3 }
    ]);
    expect(await rows('SELECT body FROM bookkeeping.notes WHERE body IN ($1, $2)', ['before', 'after'])).toEqual([]);
  });

  it('lets a full_access credential\'s request lane write', async () => {
    const ctx = contextFor('full_access', randomUUID());

    await writeNote(ctx, 'full access');

    expect(await rows('SELECT body FROM bookkeeping.notes WHERE body = $1', ['full access'])).toEqual([{ body: 'full access' }]);
  });
});

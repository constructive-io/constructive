/**
 * A read_only credential's request lane is read-only, but the usage and
 * inference-log rows the server writes for that request are its own
 * bookkeeping: they must not inherit the read-only setting, or a read_only
 * caller's model usage would go unrecorded.
 */
import type { Request } from 'express';

import type { InferenceLogEntry } from '../src/billing-client';
import type { LoaderRegistry } from '../src/loaders/registry';
import type { ApiStructure, BillingConfig, InferenceLogConfig } from '../src/types';

const applied: Array<Record<string, string>> = [];

jest.mock('../src/pg-client', () => ({
  withPgClient: jest.fn(
    async (_pool: unknown, settings: Record<string, string>, fn: (client: unknown) => Promise<unknown>) => {
      applied.push(settings);
      return fn({ query: jest.fn().mockResolvedValue({ rows: [{ allowed: true }] }) });
    }
  )
}));

jest.mock('pg-cache', () => ({ getPgPool: jest.fn(() => ({})) }));

import { buildContext } from '../src/context';

const api = {
  apiId: 'api-1',
  databaseId: 'db-1',
  tenantPool: {},
  anonRole: 'anonymous',
  roleName: 'authenticated',
  schema: ['public'],
  domains: [],
  isPublic: true
} as unknown as ApiStructure;

const billing: BillingConfig = {
  publicSchema: 'billing_public',
  privateSchema: 'billing_private',
  recordUsageFunction: 'record_usage',
  checkBillingQuotaFunction: 'check_billing_quota'
};

const inferenceLog: InferenceLogConfig = { schema: 'inference_public', tableName: 'inference_log' };

const loaders = {
  resolve: async (name: string) => (name === 'billing' ? billing : name === 'inferenceLog' ? inferenceLog : undefined)
} as unknown as LoaderRegistry;

const entry: InferenceLogEntry = {
  entityId: 'entity-1',
  actorId: 'user-1',
  model: 'nomic-embed-text',
  provider: 'ollama',
  service: 'agentic',
  operation: 'embed',
  inputTokens: 3,
  outputTokens: 0,
  totalTokens: 3,
  latencyMs: 5,
  status: 'success'
};

const contextFor = (accessLevel: string) =>
  buildContext(
    {
      api,
      token: { user_id: 'user-1', entity_id: 'entity-1', access_level: accessLevel },
      requestId: 'req-1'
    } as unknown as Request,
    { loaders }
  )!;

beforeEach(() => {
  applied.length = 0;
});

describe('a read_only credential', () => {
  it('runs the request lane read-only', async () => {
    const ctx = contextFor('read_only');

    await ctx.withPgClient(async (): Promise<void> => undefined);

    expect(applied).toEqual([expect.objectContaining({ transaction_read_only: 'on', 'jwt.claims.user_id': 'user-1' })]);
  });

  it('records usage and the inference log without the read-only setting, under the same claims', async () => {
    const ctx = contextFor('read_only');
    const billingClient = await ctx.useBilling();

    await billingClient!.checkQuota('nomic-embed-text');
    await billingClient!.recordUsage('nomic-embed-text', 3);
    await billingClient!.logInference(entry);

    expect(applied).toHaveLength(3);
    for (const settings of applied) {
      expect(settings).not.toHaveProperty('transaction_read_only');
      expect(settings['jwt.claims.user_id']).toBe('user-1');
      expect(settings['role']).toBe('authenticated');
    }
  });
});

describe('a full_access credential', () => {
  it('runs the request lane read-write', async () => {
    const ctx = contextFor('full_access');

    await ctx.withPgClient(async (): Promise<void> => undefined);

    expect(applied[0]).not.toHaveProperty('transaction_read_only');
  });
});

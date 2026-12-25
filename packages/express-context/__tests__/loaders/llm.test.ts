import type { Pool } from 'pg';

import { llmLoader } from '../../src/loaders/llm';
import type { LoaderContext } from '../../src/loaders/types';

const query = jest.fn();
const ctx = (databaseId = 'db-a'): LoaderContext => ({
  databaseId,
  routingPool: {} as Pool,
  tenantPool: { query } as unknown as Pool
});

beforeEach(() => {
  llmLoader.invalidate();
  query.mockReset();
});

it('reads the models through the tenant-keyed login reader and caches them', async () => {
  query.mockResolvedValue({ rows: [{ embedding_model: 'tenant-embed', chat_model: 'tenant-chat' }] });
  await expect(llmLoader.resolve(ctx())).resolves.toEqual({
    embeddingModel: 'tenant-embed',
    chatModel: 'tenant-chat'
  });
  await llmLoader.resolve(ctx());
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('function_resolution.model_settings($1)'), ['db-a']);
});

it('never answers one database with another database models', async () => {
  query.mockImplementation(async (_sql: string, [databaseId]: string[]) => ({
    rows: [{ embedding_model: `${databaseId}-embed`, chat_model: null }]
  }));
  await expect(llmLoader.resolve(ctx('db-a'))).resolves.toEqual({ embeddingModel: 'db-a-embed', chatModel: null });
  await expect(llmLoader.resolve(ctx('db-b'))).resolves.toEqual({ embeddingModel: 'db-b-embed', chatModel: null });
  await expect(llmLoader.resolve(ctx('db-a'))).resolves.toEqual({ embeddingModel: 'db-a-embed', chatModel: null });
  expect(query).toHaveBeenCalledTimes(2);
});

it('keeps an unset model null, for the caller to fill from its runtime configuration', async () => {
  query.mockResolvedValue({ rows: [{ embedding_model: null, chat_model: null }] });
  await expect(llmLoader.resolve(ctx())).resolves.toEqual({ embeddingModel: null, chatModel: null });
});

it('reads nothing but the two models', async () => {
  query.mockResolvedValue({ rows: [{ embedding_model: 'm', chat_model: null }] });
  await llmLoader.resolve(ctx());
  const [sql] = query.mock.calls[0];
  expect(sql.replace(/\s+/g, ' ').trim()).toBe(
    'SELECT embedding_model, chat_model FROM function_resolution.model_settings($1)'
  );
});

it('propagates lookup failures instead of treating them as an unconfigured database', async () => {
  query.mockRejectedValue(new Error('reader unavailable'));
  await expect(llmLoader.resolve(ctx())).rejects.toThrow('reader unavailable');
});

it('refuses unkeyed discovery', async () => {
  await expect(llmLoader.resolve(ctx(''))).rejects.toThrow('context carries no databaseId');
  expect(query).not.toHaveBeenCalled();
});

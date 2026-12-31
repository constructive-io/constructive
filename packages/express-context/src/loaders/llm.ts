/**
 * LLM Model Loader
 *
 * Resolves the embedding and chat models one database's requests run against,
 * through the database's login-only reader `function_resolution.model_settings`.
 *
 * The reader answers with the models the database configured (its own value,
 * else the platform's), or NULL where none is set. A NULL model is left for
 * the caller to fill from its runtime configuration (`@constructive-io/llm-env`).
 */

import type { LlmConfig } from '../types';
import { createModuleLoader } from './create-loader';
import { type LoaderContext, type ModuleLoader, requireDatabaseId } from './types';

// ─── SQL ────────────────────────────────────────────────────────────────────

const MODEL_SETTINGS_SQL = `
  SELECT embedding_model, chat_model
  FROM function_resolution.model_settings($1)
`;

// ─── Row Types ──────────────────────────────────────────────────────────────

interface ModelSettingsRow {
  embedding_model: string | null;
  chat_model: string | null;
}

// ─── Loader ─────────────────────────────────────────────────────────────────

export const llmLoader: ModuleLoader<LlmConfig> = createModuleLoader<LlmConfig>({
  name: 'llm',
  ttlMs: 5 * 60_000,
  async resolve(ctx: LoaderContext) {
    const { tenantPool, databaseId } = ctx;
    requireDatabaseId(databaseId, 'llm');

    const result = await tenantPool.query<ModelSettingsRow>(
      MODEL_SETTINGS_SQL,
      [databaseId],
    );
    const row = result.rows[0];
    if (!row) return undefined;

    return {
      embeddingModel: row.embedding_model,
      chatModel: row.chat_model,
    };
  },
});

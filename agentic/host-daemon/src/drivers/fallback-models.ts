// The models to offer before a CLI has answered with its own list. One catalog,
// shared by the drivers and by apps that list models before loading a driver.

import {
  harnessDisplayName,
  type HarnessId,
  harnessProviderId,
  type ModelInfo,
} from '../contracts.js';

export type AcpFallbackModel = {
  id: string;
  name: string;
  contextWindow?: number;
  supportsImages?: boolean;
};

const CLAUDE_CONTEXT_WINDOW = 200_000;
const GEMINI_CONTEXT_WINDOW = 1_000_000;
export const DEFAULT_CODEX_CONTEXT_WINDOW = 400_000;

export const ANTIGRAVITY_FALLBACK_MODELS: readonly AcpFallbackModel[] = [
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    contextWindow: GEMINI_CONTEXT_WINDOW,
    supportsImages: true,
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    contextWindow: GEMINI_CONTEXT_WINDOW,
    supportsImages: true,
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    contextWindow: GEMINI_CONTEXT_WINDOW,
    supportsImages: true,
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    contextWindow: CLAUDE_CONTEXT_WINDOW,
    supportsImages: true,
  },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    contextWindow: CLAUDE_CONTEXT_WINDOW,
    supportsImages: true,
  },
];

function makeHarnessModel(
  harness: HarnessId,
  id: string,
  name: string,
  contextWindow: number,
): ModelInfo {
  return {
    provider: harnessProviderId(harness),
    id,
    name,
    harness,
    harnessName: harnessDisplayName(harness),
    supportsImages: true,
    contextWindow,
  };
}

export const DEFAULT_CLAUDE_MODELS: readonly ModelInfo[] = [
  makeHarnessModel('claude', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', CLAUDE_CONTEXT_WINDOW),
  makeHarnessModel('claude', 'claude-opus-5-5', 'Claude Opus 5.5', CLAUDE_CONTEXT_WINDOW),
  makeHarnessModel('claude', 'claude-haiku-5-5', 'Claude Haiku 5.5', CLAUDE_CONTEXT_WINDOW),
];

export const DEFAULT_CODEX_MODELS: readonly ModelInfo[] = [
  makeHarnessModel('codex', 'gpt-6-luna', 'GPT-6-Luna', DEFAULT_CODEX_CONTEXT_WINDOW),
  makeHarnessModel('codex', 'gpt-5.6-luna', 'GPT-5.6-Luna', DEFAULT_CODEX_CONTEXT_WINDOW),
  makeHarnessModel('codex', 'gpt-5.4', 'GPT-5.4', DEFAULT_CODEX_CONTEXT_WINDOW),
];

const FALLBACK_MODELS: Partial<Record<HarnessId, readonly ModelInfo[]>> = {
  antigravity: ANTIGRAVITY_FALLBACK_MODELS.filter((m) => m.id.startsWith('gemini-')).map((m) =>
    makeHarnessModel('antigravity', m.id, m.name, GEMINI_CONTEXT_WINDOW),
  ),
  claude: DEFAULT_CLAUDE_MODELS,
  codex: DEFAULT_CODEX_MODELS,
};

/** The fallback models of the given harnesses, as copies the caller may change. */
export function fallbackModelsForHarnesses(harnesses: readonly HarnessId[]): ModelInfo[] {
  return harnesses.flatMap((id) => (FALLBACK_MODELS[id] ?? []).map((model) => ({ ...model })));
}

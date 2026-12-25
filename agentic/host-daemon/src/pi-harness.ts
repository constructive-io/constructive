// Real pi coding agent harness for standalone `constructive-host`.
//
// Dynamically loads `@earendil-works/pi-coding-agent` at runtime so
// `@constructive-db/host-daemon` remains lightweight and zero-Electron while
// running full multi-turn, streaming, steerable, cooperatively abortable pi
// sessions on headless Linux/EC2/Mac Mini hosts.

import path from 'node:path';

import type { HarnessSession, HarnessTurnCallbacks, HostHarness } from './harness.js';
import type { HostModelInfo } from './types.js';

export interface PiHarnessOptions {
  /** Directory for pi sessions and agent state (models.json, auth, etc.). */
  agentDir: string;
  /** Optional subdirectory for persisted pi session jsonl files. */
  sessionsDir?: string;
}

interface PiAgentEventLike {
  type?: string;
  assistantMessageEvent?: {
    type?: string;
    delta?: string;
  };
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  result?: unknown;
  isError?: boolean;
  message?: {
    role?: string;
    content?: unknown;
    stopReason?: string;
    errorMessage?: string;
  };
}

interface PiSessionLike {
  subscribe(listener: (event: PiAgentEventLike) => void): () => void;
  prompt(text: string): Promise<void>;
  steer(text: string): Promise<void>;
  abort(): Promise<void>;
  clearQueue?(): void;
  setModel?(model: unknown): Promise<void>;
  setThinkingLevel?(level: string): void;
  getContextUsage?(): { tokens: number | null; contextWindow: number; percent: number | null } | undefined;
  bindExtensions?(opts: { uiContext?: Record<string, unknown> }): Promise<void>;
  dispose(): void;
}

interface PiSdkLike {
  createAgentSession(opts: Record<string, unknown>): Promise<{ session: PiSessionLike }>;
  SessionManager: {
    create(cwd: string, sessionDir?: string): unknown;
    continueRecent(cwd: string, sessionDir?: string): unknown;
  };
  ModelRuntime: {
    create(opts: { authPath: string; modelsPath: string }): Promise<{
      getModels(): ReadonlyArray<{ provider: string; id: string; name?: string; reasoning?: boolean }>;
      getModel(provider: string, id: string): unknown;
    }>;
  };
}

function extractAssistantText(content: unknown): { text: string; thinking: string } {
  if (typeof content === 'string') return { text: content, thinking: '' };
  if (!Array.isArray(content)) return { text: '', thinking: '' };
  let text = '';
  let thinking = '';
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const p = part as Record<string, unknown>;
    if (p.type === 'text' && typeof p.text === 'string') text += p.text;
    if (p.type === 'thinking' && typeof p.thinking === 'string') thinking += p.thinking;
  }
  return { text, thinking };
}

/**
 * Dynamically creates a `HostHarness` backed by `@earendil-works/pi-coding-agent`.
 * Throws a clear message if the SDK package is not installed in the runtime.
 */
export async function createPiHostHarness(opts: PiHarnessOptions): Promise<HostHarness> {
  const pkgName = '@earendil-works/pi-coding-agent';
  let sdk: PiSdkLike;
  try {
    sdk = (await import(pkgName)) as unknown as PiSdkLike;
  } catch (err) {
    throw new Error(
      `Failed to load ${pkgName} for standalone pi harness: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: path.join(opts.agentDir, 'auth.json'),
    modelsPath: path.join(opts.agentDir, 'models.json'),
  });

  return {
    name: 'pi',
    async listModels(): Promise<HostModelInfo[]> {
      return modelRuntime.getModels().map((m) => ({
        provider: m.provider,
        id: m.id,
        name: m.name ?? m.id,
        reasoning: Boolean(m.reasoning),
      }));
    },
    async createSession({ chatId, cwd, model, thinkingLevel }): Promise<HarnessSession> {
      const sessionDir = opts.sessionsDir ? path.join(opts.sessionsDir, chatId) : undefined;
      // Without a per-chat directory the most recent session could be another chat's.
      const sessionManager = sessionDir
        ? sdk.SessionManager.continueRecent(cwd, sessionDir)
        : sdk.SessionManager.create(cwd);
      const { session } = await sdk.createAgentSession({
        cwd,
        agentDir: opts.agentDir,
        modelRuntime,
        sessionManager,
        // A reopened session would otherwise restore what it last ran with.
        ...(model ? { model: modelRuntime.getModel(model.provider, model.id) } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
      });

      let activeCallbacks: HarnessTurnCallbacks | null = null;
      let accText = '';
      let accThinking = '';
      let turnError: string | undefined;

      if (typeof session.bindExtensions === 'function') {
        await session.bindExtensions({
          uiContext: {
            confirm: async (title: string, message: string) => {
              if (!activeCallbacks) return false;
              const decision = await activeCallbacks.requestApproval({
                tool: 'confirm',
                title,
                message,
              });
              return decision === 'allow' || decision === 'allow_always';
            },
            notify: () => {},
            setStatus: () => {},
          },
        });
      }

      const unsubscribe = session.subscribe((event) => {
        const cb = activeCallbacks;
        if (!cb || !event?.type) return;

        if (event.type === 'message_update' && event.assistantMessageEvent) {
          const inner = event.assistantMessageEvent;
          if (inner.type === 'text_delta' && typeof inner.delta === 'string') {
            accText += inner.delta;
            cb.onTextDelta(inner.delta);
          } else if (inner.type === 'thinking_delta' && typeof inner.delta === 'string') {
            accThinking += inner.delta;
            cb.onThinkingDelta(inner.delta);
          }
          return;
        }

        if (event.type === 'tool_execution_start') {
          cb.onToolStart({
            id: event.toolCallId ?? `tool-${Date.now()}`,
            name: event.toolName ?? 'tool',
            input: event.args,
          });
          return;
        }

        if (event.type === 'tool_execution_end') {
          cb.onToolEnd({
            id: event.toolCallId ?? '',
            output: event.result,
            isError: Boolean(event.isError),
          });
          return;
        }

        if (event.type === 'message_end' && event.message?.role === 'assistant') {
          // Pi reports a provider failure on the message rather than rejecting the prompt.
          const { stopReason, errorMessage } = event.message;
          turnError = stopReason === 'error' ? errorMessage || 'Agent turn failed' : undefined;
          const parsed = extractAssistantText(event.message.content);
          if (!accText && parsed.text) accText = parsed.text;
          if (!accThinking && parsed.thinking) accThinking = parsed.thinking;
          const usage = session.getContextUsage?.();
          if (usage && usage.tokens != null && usage.percent != null) {
            cb.onContextUsage?.({
              tokens: usage.tokens,
              contextWindow: usage.contextWindow,
              percent: usage.percent,
            });
          }
        }
      });

      return {
        id: chatId,
        async runTurn({ prompt, signal, callbacks }) {
          activeCallbacks = callbacks;
          accText = '';
          accThinking = '';
          turnError = undefined;
          const onAbort = () => {
            session.clearQueue?.();
            void session.abort();
          };
          signal.addEventListener('abort', onAbort, { once: true });
          try {
            await session.prompt(prompt);
            if (turnError && !signal.aborted) throw new Error(turnError);
            return {
              finalText: accText,
              ...(accThinking ? { finalThinking: accThinking } : {}),
            };
          } finally {
            signal.removeEventListener('abort', onAbort);
            activeCallbacks = null;
          }
        },
        steer(text: string) {
          void session.steer(text);
        },
        async setModel(provider: string, id: string) {
          const found = modelRuntime.getModel(provider, id);
          if (found && session.setModel) {
            await session.setModel(found);
          }
        },
        async setThinkingLevel(level: string) {
          session.setThinkingLevel?.(level);
        },
        async dispose() {
          unsubscribe();
          session.dispose();
        },
      };
    },
  };
}

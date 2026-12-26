// Real pi coding agent harness for standalone `constructive-host`.
//
// Dynamically loads `@earendil-works/pi-coding-agent` at runtime so
// `@constructive-db/host-daemon` remains lightweight and zero-Electron while
// running full multi-turn, streaming, steerable, cooperatively abortable pi
// sessions on headless Linux/EC2/Mac Mini hosts.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createPermissionEngine, isSecretFile } from '@agentic-kit/permissions';
import {
  createPermissionsExtension,
  type PermissionsExtensionOptions,
} from '@agentic-kit/permissions/pi';

import { DEFAULT_PERMISSION_MODE } from './contracts.js';
import type { HarnessSession, HarnessTurnCallbacks, HostHarness } from './harness.js';
import type { HostApprovalRequest, HostModelInfo } from './types.js';
import { isInsideRoot } from './workspace-ops.js';

export interface PiHarnessOptions {
  /** Directory for pi sessions and agent state (models.json, auth, etc.). */
  agentDir: string;
  /** Optional subdirectory for persisted pi session jsonl files. */
  sessionsDir?: string;
  /** Files and folders the agent may not touch in any permission mode, on top of the usual credential stores. */
  denyPaths?: readonly string[];
  /** Values to hide from the model, by name, on top of those in the environment and the workspace. */
  secrets?: Record<string, string>;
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
  bindExtensions(bindings: object): Promise<void>;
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
  SettingsManager: {
    create(cwd: string, agentDir: string, opts: { projectTrusted: boolean }): unknown;
  };
  DefaultResourceLoader: new (opts: Record<string, unknown>) => { reload(): Promise<void> };
  createBashToolDefinition: NonNullable<PermissionsExtensionOptions['bash']>['createDefinition'];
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
 * Pi puts a project's AGENTS.md or CLAUDE.md into the prompt before any check or redaction,
 * and in a cloned repository that file can be a link to a secret.
 */
function isOwnText(file: string): boolean {
  const real = fs.realpathSync.native(file);
  return isInsideRoot(fs.realpathSync.native(path.dirname(file)), real) && !isSecretFile(real);
}

/** For clients that show the reason of an ask but not its `always`. */
function describeAlways(
  { kind, text, caveat }: NonNullable<HostApprovalRequest['always']>,
  access: string,
): string {
  if (kind === 'path') return `"Always" allows ${access}s in ${text} in this chat.`;
  if (kind === 'exact') return '"Always" allows exactly this command in this chat.';
  const later = caveat ? ', also after the agent changed the script they run' : '';
  return `"Always" allows commands that start with ${text} in this chat${later}.`;
}

/** Pi's own text names commands of its terminal program, which nobody can type here. */
function explainMissingKey(err: Error, agentDir: string): Error {
  const [missing] = /^No (?:model selected|API key found for .+)\./.exec(err.message) ?? [];
  if (!missing) return err;
  const example = JSON.stringify({ anthropic: { type: 'api_key', key: '...' } });
  return new Error(
    `${missing} Put a key for a model on the machine, in ${path.join(agentDir, 'auth.json')}, for example ${example}, and restart constructive-host.`,
  );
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
    async createSession({
      chatId,
      cwd,
      model,
      thinkingLevel,
      permissionMode,
    }): Promise<HarnessSession> {
      let activeCallbacks: HarnessTurnCallbacks | null = null;
      let mode = permissionMode ?? DEFAULT_PERMISSION_MODE;

      const engine = createPermissionEngine({
        cwd,
        homeDir: os.homedir(),
        roots: { hardDeny: [...(opts.denyPaths ?? [])] },
      });
      await engine.refreshSecrets({ env: process.env, values: opts.secrets });
      const permissions = createPermissionsExtension({
        runId: chatId,
        engine,
        getMode: () => mode,
        approvals: {
          async request({ toolCallId, toolName, input, reason, permission }) {
            const option = permission?.grantOptions.find(({ scope }) => scope === 'chat');
            const always = option && {
              ...option.pattern,
              ...(option.caveat ? { caveat: option.caveat } : {}),
            };
            const decision = await activeCallbacks?.requestApproval({
              toolCallId,
              tool: toolName,
              title: permission?.title ?? toolName,
              message: permission?.summary ?? '',
              input,
              reason: always ? `${reason}. ${describeAlways(always, permission!.kind)}` : reason,
              ...(always ? { always } : {}),
            });
            if (decision === 'allow_always') return { decision: 'allow', grant: { scope: 'chat' } };
            return { decision: decision ?? 'deny' };
          },
        },
        bash: { cwd, createDefinition: sdk.createBashToolDefinition },
        onError: (error, phase) => console.error(`[pi] permissions, ${phase}:`, error),
      });

      // The permission check judges only Pi's own tools, so nothing may bring others along:
      // no extension and no MCP server, and nothing at all from the workspace's own settings.
      const settingsManager = sdk.SettingsManager.create(cwd, opts.agentDir, {
        projectTrusted: false,
      });
      const resourceLoader = new sdk.DefaultResourceLoader({
        cwd,
        agentDir: opts.agentDir,
        settingsManager,
        noExtensions: true,
        disabledBuiltinExtensions: ['mcp'],
        packageCommandOutput: 'capture',
        extensionFactories: [permissions.extension],
        agentsFilesOverride: ({ agentsFiles }: { agentsFiles: { path: string }[] }) => ({
          agentsFiles: agentsFiles.filter((file) => isOwnText(file.path)),
        }),
      });
      await resourceLoader.reload();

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
        settingsManager,
        resourceLoader,
        // A reopened session would otherwise restore what it last ran with.
        ...(model ? { model: modelRuntime.getModel(model.provider, model.id) } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
      });

      let accText = '';
      let accThinking = '';
      let turnError: string | undefined;

      // Starts the extensions; the permission check then reads back what the chat was granted.
      await session.bindExtensions({});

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
            await session.prompt(prompt).catch((err) => {
              throw explainMissingKey(err, opts.agentDir);
            });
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
        async setPermissionMode(next) {
          mode = next;
        },
        async dispose() {
          unsubscribe();
          session.dispose();
        },
      };
    },
  };
}

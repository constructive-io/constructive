// pi on a user's machine. The adapter is `piHarness` from `@agentic-kit/pi`,
// unchanged; what this file adds is the placement — pi's module loaded from
// the machine's own install, the host's lanes handed to it as start options —
// and the translation of pi's session events into the machine protocol's
// `AgentEvent`s. pi's model key is pi's: it reads its own auth storage under
// the agent directory, and nothing here sees it.

import type { PiHarnessRun, PiModule, StartRunOptions } from '@agentic-kit/pi';
import { piHarness } from '@agentic-kit/pi';
import type { AgentEvent } from '@constructive-db/machine-protocol';

import type { AnyHostHarness, HostSession } from '../harness';
import { defineHostHarness } from '../harness';

/**
 * pi ships as ESM; this package compiles to CommonJS too, where `import()`
 * would be rewritten to `require` and fail on it.
 */
const importModule = new Function('specifier', 'return import(specifier);') as (
  specifier: string
) => Promise<unknown>;

export const PI_PACKAGE = '@earendil-works/pi-coding-agent';

export type LoadPi = () => Promise<PiModule>;

/** pi as installed on this machine, checked for the surface the embed needs. */
export const loadPi: LoadPi = async () => {
  let loaded: Partial<PiModule>;
  try {
    loaded = (await importModule(PI_PACKAGE)) as Partial<PiModule>;
  } catch (err) {
    throw new Error(
      `agent-host: ${PI_PACKAGE} is not installed where constructive-agent-host can load it: ` +
        `${(err as Error).message}`,
      { cause: err }
    );
  }
  const missing = (['createAgentSession', 'DefaultResourceLoader'] as const).filter(
    name => loaded[name] === undefined
  );
  if (missing.length) {
    throw new Error(
      `agent-host: ${PI_PACKAGE} exports no ${missing.join(', ')} — ` +
        'the installed pi is not one this host can embed'
    );
  }
  return loaded as PiModule;
};

/** The events of pi's session this host reads; a subset of pi's own union. */
type PiSessionEvent =
  | { type: 'agent_start' }
  | { type: 'agent_end'; willRetry?: boolean }
  | {
      type: 'message_end';
      message: {
        role: string;
        content: readonly { type: string; text?: string }[];
        /** pi's `StopReason`: `stop`, `length`, `toolUse`, `error`, `aborted`, … */
        stopReason?: string;
        errorMessage?: string;
      };
    }
  | { type: 'tool_execution_start'; toolCallId: string; toolName: string; args: unknown }
  | { type: 'tool_execution_end'; toolCallId: string; result: unknown; isError?: boolean }
  | { type: 'auto_retry_start'; attempt: number; maxAttempts: number; errorMessage: string }
  | { type: string };

/** What of pi's session the host drives; `PiHarnessRun['session']` satisfies it. */
export interface PiSessionLike {
  prompt(text: string, options?: { streamingBehavior: 'followUp' }): Promise<void>;
  subscribe(listener: (event: PiSessionEvent) => void): void;
  abort(): Promise<void>;
}

/**
 * The line a failed turn is reported with, or undefined when the turn ended
 * well. pi's `stop` and `length` are answers; `error` and `aborted` are not.
 */
function failureOf(ended: { stopReason?: string; errorMessage?: string } | undefined): string | undefined {
  if (ended === undefined) return undefined;
  const { stopReason, errorMessage } = ended;
  if (stopReason !== 'error' && stopReason !== 'aborted') return undefined;
  if (errorMessage !== undefined && errorMessage.length > 0) return errorMessage;
  return `turn ended: ${stopReason}`;
}

/** pi's session as a host session: prompts in, `AgentEvent`s out. */
export function attachPiSession(
  session: PiSessionLike,
  modelFallbackMessage?: string
): HostSession {
  const eventListeners: Array<(event: AgentEvent) => void> = [];
  const warningListeners: Array<(message: string) => void> = [];
  const emit = (event: AgentEvent): void => {
    for (const listener of eventListeners) listener(event);
  };
  const warn = (message: string): void => {
    for (const listener of warningListeners) listener(message);
  };
  let turnRunning = false;
  let queuedFallback = modelFallbackMessage;
  // How the last assistant message of this turn ended, so `agent_end` can say
  // whether the turn succeeded: pi ends a turn on a model error or an abort the
  // same way it ends a good one, and a client told `ok: true` after a failure
  // has no way to know it should retry.
  let ended: { stopReason?: string; errorMessage?: string } | undefined;

  session.subscribe(event => {
    switch (event.type) {
    case 'agent_start':
      ended = undefined;
      turnRunning = true;
      return;
    case 'message_end': {
      const { message } = event as Extract<PiSessionEvent, { type: 'message_end' }>;
      if (message.role !== 'assistant') return;
      ended = { stopReason: message.stopReason, errorMessage: message.errorMessage };
      const text = message.content
        .filter(part => part.type === 'text' && typeof part.text === 'string')
        .map(part => part.text)
        .join('');
      if (text.length > 0) emit({ kind: 'text', text });
      return;
    }
    case 'tool_execution_start': {
      const call = event as Extract<PiSessionEvent, { type: 'tool_execution_start' }>;
      emit({ kind: 'tool_call', id: call.toolCallId, name: call.toolName, input: call.args });
      return;
    }
    case 'tool_execution_end': {
      const result = event as Extract<PiSessionEvent, { type: 'tool_execution_end' }>;
      emit({
        kind: 'tool_result',
        id: result.toolCallId,
        output: result.result,
        ...(result.isError ? { isError: true } : {})
      });
      return;
    }
    case 'agent_end': {
      const end = event as Extract<PiSessionEvent, { type: 'agent_end' }>;
      turnRunning = false;
      if (end.willRetry) return;
      const failure = failureOf(ended);
      ended = undefined;
      if (failure !== undefined) emit({ kind: 'result', ok: false, summary: failure });
      else emit({ kind: 'result', ok: true });
      return;
    }
    case 'auto_retry_start': {
      const retry = event as Extract<PiSessionEvent, { type: 'auto_retry_start' }>;
      warn(`model call failed, retry ${retry.attempt}/${retry.maxAttempts}: ${retry.errorMessage}`);
      return;
    }
    default:
      return;
    }
  });

  return {
    prompt: text =>
      session.prompt(text, turnRunning ? { streamingBehavior: 'followUp' } : undefined),
    onEvent: listener => {
      eventListeners.push(listener);
    },
    onWarning: listener => {
      warningListeners.push(listener);
      if (queuedFallback !== undefined) {
        const message = queuedFallback;
        queuedFallback = undefined;
        listener(message);
      }
    },
    abort: () => {
      void session.abort().catch((err: unknown) => {
        warn(`abort failed: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
  };
}

export interface PiHostHarnessOptions {
  /** How pi is loaded; tests inject a fake module. */
  loadPi?: LoadPi;
}

export function createPiHostHarness(options: PiHostHarnessOptions = {}): AnyHostHarness {
  const load = options.loadPi ?? loadPi;
  return defineHostHarness<StartRunOptions, PiHarnessRun>({
    adapter: piHarness,
    async compose(lanes) {
      const pi = await load();
      return {
        pi,
        runId: lanes.runId,
        cwd: lanes.cwd,
        ...(lanes.agentDir !== undefined ? { agentDir: lanes.agentDir } : {}),
        log: lanes.log,
        gate: lanes.gate
      };
    },
    attach(run) {
      // pi opens a session with no model at all when this machine has no
      // provider credential — it neither throws nor can it ever answer a
      // prompt. Newer pi puts an `unknown` placeholder in the model slot rather
      // than leaving it empty; both shapes mean the same thing. That is a
      // missing requirement, so the run fails here, before the first chat,
      // with the bootstrap the machine's owner must run.
      const model = run.session.model;
      if (model === undefined || model.provider === 'unknown') {
        throw new Error(
          'pi has no model to run on because no provider credential is configured on this machine — ' +
            `sign in with \`pi auth login <provider>\` or set the provider's API key in the ` +
            'environment (for example ANTHROPIC_API_KEY), then start constructive-agent-host again'
        );
      }
      return attachPiSession(run.session, run.modelFallbackMessage);
    }
  });
}

export const piHostHarness = createPiHostHarness();

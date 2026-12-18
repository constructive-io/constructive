import { startRun } from '@agentic-kit/pi';

import type { CreateCodingSession } from './session';

export interface PiCodingSessionOptions {
  cwd: string;
  runId?: string;
  agentDir?: string;
  sessionsDir?: string;
}

export function createPiCodingSession(options: PiCodingSessionOptions): CreateCodingSession {
  return async ({ emit, approve }) => {
    const pi = await import('@earendil-works/pi-coding-agent');
    const { cwd, sessionsDir } = options;
    const sessionManager = pi.SessionManager.create(cwd, sessionsDir);
    const embedded = await startRun({
      pi,
      cwd,
      agentDir: options.agentDir,
      runId: options.runId ?? sessionManager.getSessionId(),
      session: {
        sessionManager,
        settingsManager: pi.SettingsManager.create(cwd, options.agentDir, { projectTrusted: false })
      },
      gate: {
        policy: { defaultDecision: 'ask' },
        approvals: {
          request: ({ toolName, input, reason }) => approve(toolName, input, reason)
        }
      },
      async createResourceLoader(request) {
        const loader = new pi.DefaultResourceLoader({
          ...request,
          noExtensions: true,
          disabledBuiltinExtensions: ['mcp'],
          settingsManager: pi.SettingsManager.inMemory({}, { projectTrusted: false }),
          packageCommandOutput: 'capture'
        });
        await loader.reload();
        const { errors } = loader.getExtensions();
        if (errors.length) throw new Error(errors.map(({ error }) => error).join('\n'));
        return loader;
      }
    });
    const { session } = embedded;

    let turnError: string | undefined;
    const unsubscribe = session.subscribe((event) => {
      switch (event.type) {
      case 'message_update': {
        const delta = event.assistantMessageEvent;
        if (delta.type === 'text_delta' && delta.delta) {
          emit({ kind: 'text', text: delta.delta });
        }
        break;
      }
      case 'tool_execution_start':
        emit({ kind: 'tool_call', id: event.toolCallId, name: event.toolName, input: event.args });
        break;
      case 'tool_execution_end':
        emit({
          kind: 'tool_result',
          id: event.toolCallId,
          output: event.result,
          isError: event.isError
        });
        break;
      case 'agent_end': {
        if (event.willRetry) break;
        const last = event.messages.at(-1);
        if (last?.role === 'assistant' && (last.stopReason === 'error' || last.stopReason === 'aborted')) {
          turnError = last.errorMessage ?? last.stopReason;
        }
        break;
      }
      }
    });

    return {
      id: session.sessionId,
      async prompt(text) {
        turnError = undefined;
        await session.prompt(text, { source: 'rpc', expandPromptTemplates: false });
        if (turnError) throw new Error(turnError);
      },
      abort: () => session.abort(),
      async close() {
        unsubscribe();
        await embedded.close();
      }
    };
  };
}

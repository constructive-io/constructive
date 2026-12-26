// What a chat adds to its run log: Pi v3 entries made from the host's own snapshot.

import {
  type HarnessId,
  isHarnessId,
  STEER_ENTRY_TYPE,
} from './contracts.js';
import { RunLogProjector } from './drivers/index.js';
import type { HostChatSnapshot, HostMessage, HostToolCall } from './types.js';

/** One entry of the log, made only when it is sent. */
export interface RunLogFact {
  /** The same after a restart, and unique in its chat. */
  key: string;
  at: number;
  write(log: RunLogProjector): void;
}

const isSettled = ({ endedAt, status }: HostToolCall): boolean =>
  endedAt !== undefined || ['ok', 'error', 'denied', 'aborted'].includes(status);

/**
 * Counts the turns of a chat. A turn often begins in the same millisecond as the one
 * before it ends, so the times alone do not tell what belongs to which.
 */
export function numberTurns(messages: readonly HostMessage[]) {
  const starts: number[] = [];
  const ofMessage = messages.map(({ role, steered, at }) => {
    if (role === 'user' && !steered) starts.push(at);
    return starts.length;
  });
  return {
    ofMessage,
    ofTool: ({ startedAt }: HostToolCall) => starts.filter((at) => at <= startedAt).length,
  };
}

/**
 * In the order they happened. Approvals are left out: the platform takes no answer
 * from a machine, and a request without one would look open for ever.
 */
export function runLogFacts({ chat, messages, tools }: HostChatSnapshot, machineId: string): RunLogFact[] {
  const { provider, id: model } = chat.model ?? {};
  const facts: Array<RunLogFact & { turn: number; order: number }> = [];
  const turns = numberTurns(messages);

  for (const [i, { id, role, at, text, thinking, steered, interrupted }] of messages.entries()) {
    const turn = turns.ofMessage[i];
    if (role === 'user') {
      facts.push({ key: `msg:${id}`, turn, at, order: 0, write: (log) => log.recordUserPrompt(text, undefined, at) });
      if (steered) {
        facts.push({
          key: `steer:${id}`,
          turn,
          at,
          order: 0,
          write: (log) => log.recordCustomEntry(STEER_ENTRY_TYPE, { timestamp: at, text }, at),
        });
      }
    } else if (role === 'assistant') {
      facts.push({
        key: `msg:${id}`,
        turn,
        at,
        order: 3,
        write: (log) =>
          log.recordAssistantTurn({
            text,
            thinking,
            stopReason: interrupted ? 'aborted' : 'stop',
            provider,
            model,
            timestamp: at,
          }),
      });
      if (interrupted) facts.push({ key: `stop:${id}`, turn, at, order: 3, write: (log) => log.recordStop(at) });
    }
  }

  for (const tool of tools) {
    const { id, turnId, name, startedAt } = tool;
    const turn = turns.ofTool(tool);
    facts.push({
      key: `tc:${turnId}:${id}`,
      turn,
      at: startedAt,
      order: 1,
      write: (log) =>
        log.recordAssistantTurn({
          toolCalls: [{ id, name, arguments: tool.input as Record<string, unknown> }],
          provider,
          model,
          timestamp: startedAt,
        }),
    });
    if (!isSettled(tool)) continue;
    const at = tool.endedAt ?? startedAt;
    facts.push({
      key: `tr:${turnId}:${id}`,
      turn,
      at,
      order: 2,
      write: (log) =>
        log.recordToolResult({
          toolCallId: id,
          toolName: name,
          output: tool.output,
          isError: tool.isError || ['error', 'denied', 'aborted'].includes(tool.status),
          timestamp: at,
        }),
    });
  }

  // `sort` keeps the order of what is equal.
  facts.sort((a, b) => a.turn - b.turn || a.at - b.at || a.order - b.order);

  const session = chat.externalSession;
  if (session?.sessionId && isHarnessId(session.harness)) {
    const { harness, sessionId, hostMachineId = machineId, updatedAt = chat.updatedAt } = session;
    facts.unshift({
      key: `hs:${[harness, sessionId, hostMachineId, provider, model].join(':')}`,
      turn: 0,
      at: updatedAt,
      order: 0,
      write: (log) =>
        log.recordHarnessSession({
          harness: harness as HarnessId,
          nativeSessionId: sessionId,
          hostMachineId,
          ...(provider ? { provider } : {}),
          ...(model ? { model } : {}),
          updatedAt,
        }),
    });
  }
  return facts;
}

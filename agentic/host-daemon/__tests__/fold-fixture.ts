import type { HostChatSnapshot, HostEvent } from '@constructive-db/machine-client';

export function applyHostEventToSnapshot(
  snapshot: HostChatSnapshot,
  event: HostEvent,
): HostChatSnapshot {
  const { payload } = event;
  const nextSeq = event.seq > 0 ? Math.max(snapshot.lastSeq, event.seq) : snapshot.lastSeq;

  if (!('chatId' in payload) || payload.chatId !== snapshot.chat.id) {
    if (payload.kind === 'chat_updated' && payload.chat.id === snapshot.chat.id) {
      return { ...snapshot, chat: { ...payload.chat }, lastSeq: nextSeq };
    }
    return nextSeq !== snapshot.lastSeq ? { ...snapshot, lastSeq: nextSeq } : snapshot;
  }

  switch (payload.kind) {
  case 'turn_start':
    return {
      ...snapshot,
      chat: { ...snapshot.chat, status: 'running' },
      activeTurnId: payload.turnId,
      streamingMessage: null,
      lastSeq: nextSeq,
    };

  case 'user_message': {
    if (snapshot.messages.some((m) => m.id === payload.message.id)) {
      return { ...snapshot, lastSeq: nextSeq };
    }
    return {
      ...snapshot,
      messages: [...snapshot.messages, payload.message],
      lastSeq: nextSeq,
    };
  }

  case 'steered': {
    if (snapshot.messages.some((m) => m.id === payload.message.id)) {
      return { ...snapshot, lastSeq: nextSeq };
    }
    return {
      ...snapshot,
      messages: [...snapshot.messages, payload.message],
      lastSeq: nextSeq,
    };
  }

  case 'thinking_delta': {
    const current =
        snapshot.streamingMessage && snapshot.streamingMessage.id === payload.messageId
          ? snapshot.streamingMessage
          : { id: payload.messageId, text: '', thinking: '' };
    return {
      ...snapshot,
      streamingMessage: {
        ...current,
        thinking: current.thinking + payload.delta,
      },
      lastSeq: nextSeq,
    };
  }

  case 'text_delta': {
    const current =
        snapshot.streamingMessage && snapshot.streamingMessage.id === payload.messageId
          ? snapshot.streamingMessage
          : { id: payload.messageId, text: '', thinking: '' };
    return {
      ...snapshot,
      streamingMessage: {
        ...current,
        text: current.text + payload.delta,
      },
      lastSeq: nextSeq,
    };
  }

  case 'assistant_message': {
    const exists = snapshot.messages.some((m) => m.id === payload.message.id);
    const messages = exists
      ? snapshot.messages.map((m) => (m.id === payload.message.id ? payload.message : m))
      : [...snapshot.messages, payload.message];
    return {
      ...snapshot,
      messages,
      streamingMessage:
          snapshot.streamingMessage?.id === payload.message.id ? null : snapshot.streamingMessage,
      lastSeq: nextSeq,
    };
  }

  case 'tool_call': {
    const exists = snapshot.tools.some((t) => t.id === payload.tool.id);
    const tools = exists
      ? snapshot.tools.map((t) => (t.id === payload.tool.id ? payload.tool : t))
      : [...snapshot.tools, payload.tool];
    return { ...snapshot, tools, lastSeq: nextSeq };
  }

  case 'tool_result': {
    const tools = snapshot.tools.map((t) =>
      t.id === payload.toolCallId
        ? {
          ...t,
          output: payload.output,
          isError: payload.isError,
          endedAt: payload.endedAt,
          status: (payload.isError ? 'error' : 'ok') as typeof t.status,
        }
        : t,
    );
    return { ...snapshot, tools, lastSeq: nextSeq };
  }

  case 'approval_requested': {
    const exists = snapshot.pendingApprovals.some((a) => a.id === payload.approval.id);
    const pendingApprovals = exists
      ? snapshot.pendingApprovals
      : [...snapshot.pendingApprovals, payload.approval];
    const tools = payload.approval.toolCallId
      ? snapshot.tools.map((t) =>
        t.id === payload.approval.toolCallId
          ? { ...t, status: 'waiting_approval' as const }
          : t,
      )
      : snapshot.tools;
    return {
      ...snapshot,
      chat: { ...snapshot.chat, status: 'waiting_approval' },
      tools,
      pendingApprovals,
      lastSeq: nextSeq,
    };
  }

  case 'approval_resolved': {
    const pendingApprovals = snapshot.pendingApprovals.filter(
      (a) => a.id !== payload.approvalId,
    );
    const tools = payload.toolCallId
      ? snapshot.tools.map((t) =>
        t.id === payload.toolCallId
          ? {
            ...t,
            status: (payload.decision === 'deny' ? 'denied' : 'approved') as typeof t.status,
          }
          : t,
      )
      : snapshot.tools;
    return {
      ...snapshot,
      tools,
      pendingApprovals,
      lastSeq: nextSeq,
    };
  }

  case 'turn_end': {
    const tools = payload.interrupted
      ? snapshot.tools.map((t) =>
        t.turnId === payload.turnId &&
            (t.status === 'running' || t.status === 'waiting_approval')
          ? { ...t, status: 'aborted' as const }
          : t,
      )
      : snapshot.tools;
    return {
      ...snapshot,
      chat: { ...snapshot.chat, status: payload.ok ? 'idle' : 'error' },
      activeTurnId: snapshot.activeTurnId === payload.turnId ? null : snapshot.activeTurnId,
      streamingMessage: null,
      tools,
      contextUsage: payload.contextUsage ?? snapshot.contextUsage,
      lastSeq: nextSeq,
    };
  }

  case 'permission_mode_changed':
    return {
      ...snapshot,
      chat: { ...snapshot.chat, permissionMode: payload.permissionMode },
      lastSeq: nextSeq,
    };

  default:
    return { ...snapshot, lastSeq: nextSeq };
  }
}

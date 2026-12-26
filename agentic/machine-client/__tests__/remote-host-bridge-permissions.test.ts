import { type HostEvent, RemoteHostBridge, type StreamSocketLike } from '../src';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('a chat takes the id the client gives it, and its content sync can be switched', async () => {
  const calls: unknown[] = [];
  const bridge = new RemoteHostBridge({
    relayUrl: 'https://relay.example.com',
    databaseId: 'db-1',
    machineId: 'm-1',
    label: 'Linux Box',
    getBearer: () => 'tok-123',
    fetchFn: async (input, init) => {
      calls.push([new URL(String(input)).pathname.split('/rpc')[1], JSON.parse(String(init?.body))]);
      return jsonResponse({ chat: { id: 'c-1' } });
    }
  });
  try {
    await bridge.createChat({ workspaceId: 'ws-1', id: 'c-1', contentSync: false });
    expect(await bridge.setChatContentSync('c-1', true)).toEqual({ id: 'c-1' });
    expect(calls).toEqual([
      ['/chats', { workspaceId: 'ws-1', id: 'c-1', contentSync: false }],
      ['/chats/c-1/content-sync', { enabled: true }]
    ]);
  } finally {
    bridge.dispose();
  }
});

describe('RemoteHostBridge permissions', () => {
  test('calls permission endpoints and forwards createChat permissionMode', async () => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const bridge = new RemoteHostBridge({
      relayUrl: 'https://relay.example.com',
      databaseId: 'db-1',
      machineId: 'm-1',
      label: 'Linux Box',
      getBearer: () => 'tok-123',
      fetchFn: async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        );
        const method = init?.method ?? 'GET';
        const body =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : undefined;
        calls.push({ method, path: url.pathname, body });

        if (url.pathname.endsWith('/rpc/permissions/default')) {
          return jsonResponse({
            permissionMode: method === 'GET' ? 'workspace' : body?.permissionMode
          });
        }
        if (url.pathname.endsWith('/rpc/chats/chat-1/permission-mode') && method === 'POST') {
          return jsonResponse({ permissionMode: body?.permissionMode });
        }
        if (url.pathname.endsWith('/rpc/chats') && method === 'POST') {
          return jsonResponse({
            chat: {
              id: 'chat-1',
              workspaceId: body?.workspaceId,
              title: body?.title ?? 'New chat',
              status: 'idle',
              createdAt: 1,
              updatedAt: 1,
              ...(body?.permissionMode ? { permissionMode: body.permissionMode } : {})
            }
          });
        }
        return jsonResponse({ error: 'unexpected route' }, 404);
      }
    });

    try {
      expect(await bridge.getDefaultPermissionMode()).toBe('workspace');
      expect(await bridge.setDefaultPermissionMode('full')).toEqual({ permissionMode: 'full' });
      expect(await bridge.setChatPermissionMode('chat-1', 'ask')).toEqual({
        permissionMode: 'ask'
      });
      const created = await bridge.createChat({
        workspaceId: 'ws-1',
        title: 'Fast build',
        permissionMode: 'full'
      });
      expect(created.permissionMode).toBe('full');

      expect(calls).toEqual([
        {
          method: 'GET',
          path: '/v2/databases/db-1/machines/m-1/rpc/permissions/default',
          body: undefined
        },
        {
          method: 'POST',
          path: '/v2/databases/db-1/machines/m-1/rpc/permissions/default',
          body: { permissionMode: 'full' }
        },
        {
          method: 'POST',
          path: '/v2/databases/db-1/machines/m-1/rpc/chats/chat-1/permission-mode',
          body: { permissionMode: 'ask' }
        },
        {
          method: 'POST',
          path: '/v2/databases/db-1/machines/m-1/rpc/chats',
          body: { workspaceId: 'ws-1', title: 'Fast build', permissionMode: 'full' }
        }
      ]);
    } finally {
      bridge.dispose();
    }
  });

  test('streams permission_mode_changed events and advances lastSeq', async () => {
    const openListeners: Array<() => void> = [];
    const messageListeners: Array<(ev: { data: unknown }) => void> = [];
    const fakeWs = {
      readyState: 1,
      close: () => {},
      addEventListener(type: string, listener: (ev: unknown) => void) {
        if (type === 'open') openListeners.push(listener as () => void);
        if (type === 'message') messageListeners.push(listener as (ev: { data: unknown }) => void);
      }
    } as unknown as StreamSocketLike;

    const bridge = new RemoteHostBridge({
      relayUrl: 'http://localhost:7788',
      databaseId: 'db-1',
      machineId: 'm-1',
      label: 'Linux Box',
      getBearer: () => 'tok',
      createWebSocket: () => {
        queueMicrotask(() => {
          for (const fn of openListeners) fn();
        });
        return fakeWs;
      },
      fetchFn: async () => jsonResponse({ online: true, machineId: 'm-1', facts: null })
    });

    const received: HostEvent[] = [];
    bridge.onEvent(ev => received.push(ev));

    try {
      bridge.connect();
      await new Promise(r => setTimeout(r, 25));

      const defaultEv: HostEvent = {
        seq: 10,
        ts: 1000,
        payload: { kind: 'permission_mode_changed', permissionMode: 'full' }
      };
      const chatEv: HostEvent = {
        seq: 11,
        ts: 1001,
        payload: { kind: 'permission_mode_changed', chatId: 'chat-1', permissionMode: 'ask' }
      };

      for (const ev of [defaultEv, chatEv]) {
        const frame = `id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`;
        for (const fn of messageListeners) fn({ data: frame });
      }

      expect(received).toEqual([defaultEv, chatEv]);
      expect(bridge.lastSeq).toBe(11);
    } finally {
      bridge.dispose();
    }
  });
});

import {
  type HostOverview,
  RemoteBridgeError,
  RemoteHostBridge,
  type StreamSocketLike
} from '../src';

describe('RemoteHostBridge offline handling', () => {
  test('getChatSnapshot throws on offline 404 or 502 instead of swallowing into null', async () => {
    const bridge = new RemoteHostBridge({
      relayUrl: 'http://localhost:7788',
      databaseId: 'db-1',
      machineId: 'm-1',
      label: 'MacBook',
      getBearer: () => 'tok',
      fetchFn: async () =>
        new Response(JSON.stringify({ error: 'machine offline' }), {
          status: 404,
          headers: { 'content-type': 'application/json' }
        })
    });

    try {
      await expect(bridge.getChatSnapshot('chat-1')).rejects.toMatchObject({
        name: 'RemoteBridgeError',
        status: 404
      });
    } finally {
      bridge.dispose();
    }
  });

  test('getChatSnapshot returns null when host is online and reports chat not found (404)', async () => {
    const openListeners: Array<() => void> = [];
    const fakeWs = {
      readyState: 1,
      close: () => {},
      addEventListener(type: string, listener: () => void) {
        if (type === 'open') openListeners.push(listener);
      }
    } as unknown as StreamSocketLike;

    const bridge = new RemoteHostBridge({
      relayUrl: 'http://localhost:7788',
      databaseId: 'db-1',
      machineId: 'm-1',
      label: 'MacBook',
      getBearer: () => 'tok',
      createWebSocket: () => {
        queueMicrotask(() => {
          for (const fn of openListeners) fn();
        });
        return fakeWs;
      },
      fetchFn: async input => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/status')) {
          return new Response(JSON.stringify({ online: true, machineId: 'm-1', facts: null }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({ error: 'chat not found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' }
        });
      }
    });

    try {
      bridge.connect();
      await new Promise(r => setTimeout(r, 25));
      expect(bridge.connectionState.status).toBe('connected');
      const snap = await bridge.getChatSnapshot('missing-chat');
      expect(snap).toBeNull();
    } finally {
      bridge.dispose();
    }
  });

  test('getOverview falls back to offlineReader on 502 and marks readOnlyHistoryAvailable', async () => {
    const cachedOverview: HostOverview = {
      hostId: 'm-1',
      facts: {
        hostname: 'macbook',
        platform: 'darwin',
        arch: 'arm64',
        version: '0.5.0',
        kind: 'desktop' as const,
        workspaces: [],
        capabilities: ['fs']
      },
      workspaces: [],
      chats: [],
      pendingApprovals: [],
      lastSeq: 7,
      activeTurns: 0
    };

    const bridge = new RemoteHostBridge({
      relayUrl: 'http://localhost:7788',
      databaseId: 'db-1',
      machineId: 'm-1',
      label: 'MacBook',
      getBearer: () => 'tok',
      offlineReader: {
        getOverview: async () => cachedOverview
      },
      fetchFn: async () =>
        new Response(JSON.stringify({ error: 'bad gateway' }), {
          status: 502,
          headers: { 'content-type': 'application/json' }
        })
    });

    try {
      const overview = await bridge.getOverview();
      expect(overview).toEqual(cachedOverview);
      expect(bridge.connectionState).toEqual({
        status: 'offline',
        reason: 'MacBook is offline — showing read-only synced history',
        readOnlyHistoryAvailable: true
      });
    } finally {
      bridge.dispose();
    }
  });

  test('RemoteBridgeError preserves HTTP status and message', () => {
    const err = new RemoteBridgeError(503, 'relay busy');
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('RemoteBridgeError');
    expect(err.status).toBe(503);
    expect(err.message).toBe('relay busy');
  });
});

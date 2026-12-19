import {
  decodeTunnelFrame,
  encodeTunnelFrame,
  parseTunnelRpcPath,
  parseTunnelStatusPath,
  parseTunnelStreamPath,
  TUNNEL_CLOSE_UNAUTHORIZED,
  TUNNEL_SUBPROTOCOL,
  tunnelCredentialFromSubprotocols,
  type TunnelHostFacts
} from '@constructive-db/machine-protocol';

import {
  type BridgeConnectionState,
  createMachineClient,
  type HostEvent,
  type StreamSocketLike,
  UnsupportedCapabilityError
} from '../src';

interface FakeSocketController {
  url: string;
  protocols: string[];
  socket: StreamSocketLike;
  emitOpen(): void;
  emitMessage(data: unknown): void;
  emitClose(code: number, reason?: string): void;
}

function createFakeSocket(url: string, protocols: string[]): FakeSocketController {
  let readyState = 0;
  const openListeners: Array<() => void> = [];
  const messageListeners: Array<(ev: { data: unknown }) => void> = [];
  const closeListeners: Array<(ev: { code?: number; reason?: string }) => void> = [];

  const socket = {
    get readyState() {
      return readyState;
    },
    close(code = 1000, reason = '') {
      readyState = 3;
      for (const fn of [...closeListeners]) fn({ code, reason });
    },
    addEventListener(type: string, listener: (ev?: unknown) => void) {
      if (type === 'open') openListeners.push(listener as () => void);
      if (type === 'message') messageListeners.push(listener as (ev: { data: unknown }) => void);
      if (type === 'close') {
        closeListeners.push(listener as (ev: { code?: number; reason?: string }) => void);
      }
    }
  } as StreamSocketLike;

  return {
    url,
    protocols,
    socket,
    emitOpen() {
      readyState = 1;
      for (const fn of [...openListeners]) fn();
    },
    emitMessage(data: unknown) {
      for (const fn of [...messageListeners]) fn({ data });
    },
    emitClose(code: number, reason = '') {
      readyState = 3;
      for (const fn of [...closeListeners]) fn({ code, reason });
    }
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

describe('createMachineClient <-> stock machine-protocol fixture', () => {
  const validToken = 'cnc_user_token_123';
  const dbId = 'db-alpha';
  const machineId = 'machine-42';

  test('attaches via stock v2 protocol paths/subprotocol and reattaches with monotonic ?after cursor', async () => {
    const facts: TunnelHostFacts = {
      hostname: 'dev-host',
      platform: 'linux',
      arch: 'x64',
      version: '0.5.0',
      kind: 'headless',
      workspaces: [{ id: 'ws-1', name: 'repo', cwd: '/work/repo' }],
      capabilities: ['fs', 'git', 'agent']
    };
    // Confirm facts round-trip through the strict upstream tunnel codec
    expect(decodeTunnelFrame(encodeTunnelFrame({ type: 'host_facts', facts }))).toEqual({
      type: 'host_facts',
      facts
    });

    const sockets: FakeSocketController[] = [];
    const seenAuthHeaders: string[] = [];

    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        label: 'Dev Host',
        requiredCapabilities: ['fs', 'git'],
        reconnectInitialMs: 10,
        reconnectMaxMs: 25,
        fetchFn: async (input, init) => {
          const url = new URL(
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
          );
          const auth = (init?.headers as Record<string, string> | undefined)?.authorization ?? '';
          seenAuthHeaders.push(auth);

          const statusTarget = parseTunnelStatusPath(url.pathname);
          if (statusTarget) {
            expect(statusTarget).toEqual({ databaseId: dbId, machineId });
            return jsonResponse({
              online: true,
              machineId,
              facts,
              connectedAt: '2026-12-18T00:00:00.000Z',
              activeStreams: 1,
              viewerCount: 2
            });
          }

          const rpcTarget = parseTunnelRpcPath(url.pathname);
          if (rpcTarget && rpcTarget.routePath === '/workspaces') {
            return jsonResponse({
              workspaces: [{ id: 'ws-1', name: 'repo', cwd: '/work/repo', createdAt: 1, updatedAt: 1 }]
            });
          }

          if (rpcTarget?.routePath === '/chats/chat-1/snapshot') {
            return jsonResponse({ lastSeq: 17 });
          }
          return jsonResponse({ error: 'not found' }, 404);
        },
        createWebSocket: (url, protocols) => {
          const parsedUrl = new URL(url);
          expect(parseTunnelStreamPath(parsedUrl.pathname)).toEqual({
            databaseId: dbId,
            machineId
          });
          expect(protocols[0]).toBe(TUNNEL_SUBPROTOCOL);
          expect(tunnelCredentialFromSubprotocols(protocols.join(', '))).toBe(validToken);

          const ctrl = createFakeSocket(url, protocols);
          sockets.push(ctrl);
          queueMicrotask(() => ctrl.emitOpen());
          return ctrl.socket;
        }
      },
      authorization: {
        getBearer: () => validToken
      }
    });

    const events: HostEvent[] = [];
    const states: BridgeConnectionState[] = [];
    let gapCount = 0;

    const unsubscribe = client.subscribe({
      onEvent: ev => events.push(ev),
      onGap: () => {
        gapCount++;
      },
      onConnectionChange: st => states.push(st)
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 25));

      expect(sockets).toHaveLength(1);
      expect(new URL(sockets[0].url).searchParams.get('after')).toBeNull();
      expect(client.connectionState).toEqual({
        status: 'connected',
        viewerCount: 2,
        capabilities: ['fs', 'git', 'agent']
      });
      expect(client.hasCapability('fs')).toBe(true);
      expect(client.hasCapability('terminal')).toBe(false);
      expect(() => client.assertCapabilities(['fs', 'git'])).not.toThrow();

      // Stream initial event over first attach
      const ev1: HostEvent = { seq: 14, ts: 1000, payload: { kind: 'workspaces_changed' } };
      sockets[0].emitMessage(`id: 14\ndata: ${JSON.stringify(ev1)}\n\n`);
      expect(client.lastSeq).toBe(14);
      expect(events).toEqual([ev1]);

      // Verify RPC path uses stock tunnelRpcPath
      const workspaces = await client.listWorkspaces();
      expect(workspaces).toHaveLength(1);
      expect(seenAuthHeaders.every(h => h === `Bearer ${validToken}`)).toBe(true);

      await client.getChatSnapshot('chat-1');
      // Simulate transient drop -> client reattaches from the snapshot cursor.
      sockets[0].emitClose(1006, 'network hiccup');
      await new Promise(r => setTimeout(r, 40));

      expect(sockets).toHaveLength(2);
      expect(new URL(sockets[1].url).searchParams.get('after')).toBe('17');
      expect(client.connectionState.status).toBe('connected');

      // Relay signals gap then streams seq 20
      const ev2: HostEvent = { seq: 20, ts: 2000, payload: { kind: 'chat_deleted', chatId: 'c-9' } };
      sockets[1].emitMessage(`: gap\nid: 20\ndata: ${JSON.stringify(ev2)}\n\n`);
      expect(gapCount).toBe(1);
      expect(client.lastSeq).toBe(20);
      expect(events).toEqual([ev1, ev2]);

      // Unsubscribe stops further event delivery
      unsubscribe();
      sockets[1].emitMessage(
        `id: 21\ndata: ${JSON.stringify({ seq: 21, ts: 2100, payload: { kind: 'workspaces_changed' } })}\n\n`
      );
      expect(events).toHaveLength(2);
      expect(client.lastSeq).toBe(21);
      expect(states.some(s => s.status === 'connected')).toBe(true);
    } finally {
      client.close();
    }
  });

  test('refuses attach without reconnecting when host lacks a required capability', async () => {
    const facts: TunnelHostFacts = {
      hostname: 'minimal-host',
      platform: 'linux',
      arch: 'arm64',
      version: '0.5.0',
      kind: 'headless',
      capabilities: ['fs']
    };

    let wsAttempts = 0;
    const unsupportedCalls: Array<{ missing: string[]; message: string }> = [];

    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        label: 'Minimal Host',
        requiredCapabilities: ['fs', 'git', 'terminal'],
        reconnectInitialMs: 10,
        fetchFn: async () =>
          jsonResponse({
            online: true,
            machineId,
            facts,
            connectedAt: '2026-12-18T00:00:00.000Z',
            activeStreams: 0,
            viewerCount: 0
          }),
        createWebSocket: (url, protocols) => {
          wsAttempts++;
          return createFakeSocket(url, protocols).socket;
        }
      },
      authorization: {
        getBearer: () => validToken
      },
      onUnsupportedCapability: (missing, message) => {
        unsupportedCalls.push({ missing, message });
      }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 40));

      expect(wsAttempts).toBe(0);
      expect(client.connectionState).toEqual({
        status: 'unsupported_capability',
        missing: ['git', 'terminal'],
        message: 'Minimal Host is missing required capabilities: git, terminal'
      });
      expect(unsupportedCalls).toEqual([
        {
          missing: ['git', 'terminal'],
          message: 'Minimal Host is missing required capabilities: git, terminal'
        }
      ]);
      expect(client.negotiatedCapabilities).toEqual(['fs']);
      expect(() => client.assertCapabilities(['fs', 'git'])).toThrow(UnsupportedCapabilityError);
    } finally {
      client.close();
    }
  });

  test('stops reconnecting and invokes onAuthRefused on WS 4001 unauthorized close', async () => {
    const authErrors: string[] = [];
    const sockets: FakeSocketController[] = [];

    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        reconnectInitialMs: 10,
        fetchFn: async () =>
          jsonResponse({
            online: true,
            machineId,
            facts: null
          }),
        createWebSocket: (url, protocols) => {
          const ctrl = createFakeSocket(url, protocols);
          sockets.push(ctrl);
          queueMicrotask(() => ctrl.emitClose(TUNNEL_CLOSE_UNAUTHORIZED, 'token expired'));
          return ctrl.socket;
        }
      },
      authorization: {
        getBearer: () => validToken,
        onAuthRefused: msg => authErrors.push(msg)
      }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 40));

      expect(sockets).toHaveLength(1);
      expect(client.connectionState).toEqual({
        status: 'auth_error',
        message: 'token expired'
      });
      expect(authErrors).toEqual(['token expired']);
    } finally {
      client.close();
    }
  });

  test('does not orphan sockets when wake() fires during WebSocket handshake', async () => {
    const sockets: FakeSocketController[] = [];
    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        fetchFn: async () => jsonResponse({ online: true, machineId, facts: null }),
        createWebSocket: (url, protocols) => {
          const ctrl = createFakeSocket(url, protocols);
          sockets.push(ctrl);
          // Stay in CONNECTING (readyState === 0) until manually opened
          return ctrl.socket;
        }
      },
      authorization: { getBearer: () => validToken }
    });

    try {
      client.connect();
      // Wake while openStream status fetch is in flight
      client.wake();
      await new Promise(r => setTimeout(r, 20));
      expect(sockets).toHaveLength(1);

      // Wake while WebSocket is still CONNECTING (readyState === 0)
      client.wake();
      client.connect();
      await new Promise(r => setTimeout(r, 20));
      expect(sockets).toHaveLength(1);

      sockets[0].emitOpen();
      expect(client.connectionState.status).toBe('connected');
    } finally {
      client.close();
      expect(sockets[0].socket.readyState).toBe(3);
    }
  });

  test('uses valid close code (not reserved 1006) when wake probe fails', async () => {
    let statusCalls = 0;
    const closedWith: number[] = [];
    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        reconnectInitialMs: 500,
        fetchFn: async () => {
          statusCalls++;
          if (statusCalls === 1) return jsonResponse({ online: true, machineId, facts: null });
          throw new Error('network down');
        },
        createWebSocket: (url, protocols) => {
          const ctrl = createFakeSocket(url, protocols);
          const origClose = ctrl.socket.close.bind(ctrl.socket);
          ctrl.socket.close = (code?: number, reason?: string) => {
            if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
              throw new RangeError(`Invalid WebSocket close code: ${code}`);
            }
            if (code !== undefined) closedWith.push(code);
            origClose(code, reason);
          };
          queueMicrotask(() => ctrl.emitOpen());
          return ctrl.socket;
        }
      },
      authorization: { getBearer: () => validToken }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 20));
      expect(client.connectionState.status).toBe('connected');

      client.wake();
      await new Promise(r => setTimeout(r, 20));
      expect(closedWith.length).toBe(1);
      expect(closedWith[0]).toBeGreaterThanOrEqual(3000);
      expect(closedWith[0]).toBeLessThanOrEqual(4999);
    } finally {
      client.close();
    }
  });

  test('enforces requiredCapabilities even when local: true', async () => {
    let wsAttempts = 0;
    const client = createMachineClient({
      transport: {
        relayUrl: 'http://127.0.0.1:7788',
        databaseId: dbId,
        machineId,
        label: 'Local Host',
        local: true,
        requiredCapabilities: ['fs', 'terminal'],
        fetchFn: async () =>
          jsonResponse({
            ok: true,
            facts: {
              hostname: 'localhost',
              platform: 'linux',
              arch: 'x64',
              version: '0.5.0',
              kind: 'desktop',
              capabilities: ['fs']
            }
          }),
        createWebSocket: (url, protocols) => {
          wsAttempts++;
          return createFakeSocket(url, protocols).socket;
        }
      },
      authorization: { getBearer: () => validToken }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 25));
      expect(wsAttempts).toBe(0);
      expect(client.connectionState).toEqual({
        status: 'unsupported_capability',
        missing: ['terminal'],
        message: 'Local Host is missing required capabilities: terminal'
      });
    } finally {
      client.close();
    }
  });

  test('transitions to auth_error and invokes onAuthRefused on HTTP 403 status response', async () => {
    const authErrors: string[] = [];
    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        fetchFn: async () => jsonResponse({ error: 'forbidden' }, 403)
      },
      authorization: {
        getBearer: () => validToken,
        onAuthRefused: msg => authErrors.push(msg)
      }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 25));
      expect(client.connectionState).toEqual({
        status: 'auth_error',
        message: 'You do not have permission to access this machine.'
      });
      expect(authErrors).toEqual(['You do not have permission to access this machine.']);
    } finally {
      client.close();
    }
  });

  test('wake probe HTTP 403 closes socket without reconnecting or firing duplicate auth callbacks', async () => {
    let statusCalls = 0;
    const authErrors: string[] = [];
    const client = createMachineClient({
      transport: {
        relayUrl: 'https://relay.example.com',
        databaseId: dbId,
        machineId,
        reconnectInitialMs: 10,
        fetchFn: async () => {
          statusCalls++;
          if (statusCalls === 1) return jsonResponse({ online: true, machineId, facts: null });
          return jsonResponse({ error: 'forbidden' }, 403);
        },
        createWebSocket: (url, protocols) => {
          const ctrl = createFakeSocket(url, protocols);
          queueMicrotask(() => ctrl.emitOpen());
          return ctrl.socket;
        }
      },
      authorization: {
        getBearer: () => validToken,
        onAuthRefused: msg => authErrors.push(msg)
      }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 20));
      expect(client.connectionState.status).toBe('connected');

      client.wake();
      await new Promise(r => setTimeout(r, 40));
      expect(client.connectionState.status).toBe('auth_error');
      expect(authErrors).toHaveLength(1);
    } finally {
      client.close();
    }
  });

  test('does not reuse stale facts on local reconnect when /health omits facts', async () => {
    let healthCalls = 0;
    const sockets: FakeSocketController[] = [];
    const client = createMachineClient({
      transport: {
        relayUrl: 'http://127.0.0.1:7788',
        databaseId: dbId,
        machineId,
        label: 'Local Host',
        local: true,
        requiredCapabilities: ['fs'],
        reconnectInitialMs: 10,
        fetchFn: async () => {
          healthCalls++;
          if (healthCalls === 1) {
            return jsonResponse({
              ok: true,
              facts: {
                hostname: 'localhost',
                platform: 'linux',
                arch: 'x64',
                version: '0.5.0',
                kind: 'desktop',
                capabilities: ['fs']
              }
            });
          }
          return jsonResponse({ ok: true });
        },
        createWebSocket: (url, protocols) => {
          const ctrl = createFakeSocket(url, protocols);
          sockets.push(ctrl);
          queueMicrotask(() => ctrl.emitOpen());
          return ctrl.socket;
        }
      },
      authorization: { getBearer: () => validToken }
    });

    try {
      client.connect();
      await new Promise(r => setTimeout(r, 20));
      expect(sockets).toHaveLength(1);
      expect(client.connectionState.status).toBe('connected');

      // Daemon replaced by one whose /health omits facts -> reconnect must not pass stale caps
      sockets[0].emitClose(1006, 'daemon restarted');
      await new Promise(r => setTimeout(r, 40));
      expect(sockets).toHaveLength(1);
      expect(client.connectionState).toEqual({
        status: 'unsupported_capability',
        missing: ['fs'],
        message: 'Local Host is missing required capabilities: fs'
      });
      expect(client.hasCapability('fs')).toBe(false);
      expect(() => client.assertCapabilities(['fs'])).toThrow(UnsupportedCapabilityError);
    } finally {
      client.close();
    }
  });
});

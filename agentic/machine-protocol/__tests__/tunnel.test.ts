import {
  decodeTunnelFrame,
  encodeTunnelFrame,
  hasTunnelCapability,
  isSafeTunnelRoutePath,
  MAX_HOST_FACTS_BYTES,
  MAX_TUNNEL_CHUNK_BYTES,
  missingTunnelCapabilities,
  parseTunnelMachineStatus,
  parseTunnelRpcPath,
  parseTunnelStatusPath,
  parseTunnelStreamPath,
  sanitizeTunnelHeaders,
  TUNNEL_SUBPROTOCOL,
  tunnelCredentialFromSubprotocols,
  TunnelFrame,
  tunnelRpcPath,
  tunnelStatusPath,
  tunnelStreamPath,
  tunnelSubprotocols
} from '../src/tunnel';

describe('machine-protocol v2 tunnel codec', () => {
  test('an enrolled frame may leave the owner out, but not empty', () => {
    const frame = { type: 'enrolled', machineId: 'm1', principalId: 'p1', credential: 'c', expiresAt: 1 };
    expect(decodeTunnelFrame(JSON.stringify(frame))).not.toHaveProperty('ownerId');
    expect(() => decodeTunnelFrame(JSON.stringify({ ...frame, ownerId: '' }))).toThrow(/malformed/);
  });

  test('round-trips every v2 tunnel frame type', () => {
    const frames: TunnelFrame[] = [
      {
        type: 'enrolled',
        machineId: 'm1',
        principalId: 'p1',
        credential: 'cnc_lane_v1.tok',
        expiresAt: 1700000000
      },
      {
        type: 'enrolled',
        machineId: 'm1',
        principalId: 'p1',
        ownerId: 'u1',
        credential: 'cnc_lane_v1.tok',
        expiresAt: 1700000000
      },
      {
        type: 'host_facts',
        facts: {
          hostname: 'phat-macbook',
          platform: 'darwin',
          arch: 'arm64',
          version: '0.2.0',
          kind: 'desktop',
          workspaces: [{ id: 'w1', name: 'my-app', cwd: '/Users/phat/my-app' }],
          capabilities: ['fs', 'git', 'agent']
        }
      },
      {
        type: 'stream_open',
        streamId: 's1',
        clientId: 'c1',
        kind: 'rpc',
        method: 'POST',
        path: '/chats/c1/prompt',
        headers: { 'content-type': 'application/json' },
        body: '{"text":"hello\\nworld"}',
        encoding: 'utf8'
      },
      {
        type: 'stream_open',
        streamId: 's2',
        clientId: 'c2',
        kind: 'sse',
        method: 'GET',
        path: '/events/stream?after=42'
      },
      { type: 'stream_cancel', streamId: 's2', reason: 'client_closed' },
      {
        type: 'res_head',
        streamId: 's1',
        status: 200,
        headers: { 'content-type': 'application/json' }
      },
      { type: 'stream_data', streamId: 's1', data: '{"ok":true}', encoding: 'utf8' },
      { type: 'stream_end', streamId: 's1' },
      { type: 'stream_reset', streamId: 's2', code: 'BACKPRESSURE', message: 'slow reader' },
      { type: 'ping', ts: 123456 },
      { type: 'pong', ts: 123456 },
      { type: 'error', code: 'STREAM_LIMIT', message: 'too many streams', streamId: 's3' }
    ];

    for (const frame of frames) {
      expect(decodeTunnelFrame(encodeTunnelFrame(frame))).toEqual(frame);
    }
  });

  test('encodes and parses v2 paths and subprotocols', () => {
    const rpc = tunnelRpcPath('db-1', 'm-1', '/chats/c1/prompt?wait=0');
    expect(rpc).toBe('/v2/databases/db-1/machines/m-1/rpc/chats/c1/prompt?wait=0');
    expect(parseTunnelRpcPath(rpc)).toEqual({
      databaseId: 'db-1',
      machineId: 'm-1',
      routePath: '/chats/c1/prompt?wait=0'
    });

    const stream = tunnelStreamPath('db-1', 'm-1');
    expect(stream).toBe('/v2/databases/db-1/machines/m-1/stream');
    expect(parseTunnelStreamPath(stream)).toEqual({ databaseId: 'db-1', machineId: 'm-1' });

    const status = tunnelStatusPath('db-1', 'm-1');
    expect(status).toBe('/v2/databases/db-1/machines/m-1/status');
    expect(parseTunnelStatusPath(status)).toEqual({ databaseId: 'db-1', machineId: 'm-1' });

    const subs = tunnelSubprotocols('secret-token');
    expect(subs).toEqual([TUNNEL_SUBPROTOCOL, 'secret-token']);
    expect(tunnelCredentialFromSubprotocols(subs.join(', '))).toBe('secret-token');
    expect(tunnelCredentialFromSubprotocols(TUNNEL_SUBPROTOCOL)).toBeNull();
    expect(tunnelCredentialFromSubprotocols('other.v1, secret')).toBeNull();
  });

  test('rejects unsafe tunnel route paths', () => {
    expect(isSafeTunnelRoutePath('/overview')).toBe(true);
    expect(isSafeTunnelRoutePath('/events/stream?after=10&topic=chat')).toBe(true);
    expect(isSafeTunnelRoutePath('//evil.com/x')).toBe(false);
    expect(isSafeTunnelRoutePath('/../etc/passwd')).toBe(false);
    expect(isSafeTunnelRoutePath('/a/%2e%2e/b')).toBe(false);
    expect(isSafeTunnelRoutePath('relative')).toBe(false);
    expect(isSafeTunnelRoutePath('/bad\r\nheader')).toBe(false);
    expect(parseTunnelRpcPath('/v2/databases/db-1/machines/m-1/rpc/../secret')).toBeNull();
  });

  test('strips hop-by-hop and sensitive credential headers', () => {
    const cleaned = sanitizeTunnelHeaders({
      Authorization: 'Bearer secret',
      Cookie: 'sid=abc',
      Host: 'machines.localhost',
      Origin: 'https://app.localhost',
      Referer: 'https://app.localhost/chat',
      'Sec-Fetch-Site': 'cross-site',
      'X-Constructive-Remote': '0',
      'Content-Type': 'application/json',
      'Last-Event-ID': '42',
      'X-Bad-Val': 'foo\r\nbar',
      'x-machine-id': 'spoof'
    });
    expect(cleaned).toEqual({
      'content-type': 'application/json',
      'last-event-id': '42'
    });
  });

  test('rejects malformed frames and oversized host facts', () => {
    expect(() => decodeTunnelFrame('not-json')).toThrow(/not JSON/);
    expect(() => decodeTunnelFrame('[]')).toThrow(/not an object/);
    expect(() => decodeTunnelFrame('{"type":"unknown"}')).toThrow(/unknown tunnel frame type/);
    expect(() =>
      decodeTunnelFrame(
        JSON.stringify({
          type: 'stream_open',
          streamId: 's1',
          clientId: 'c1',
          kind: 'rpc',
          method: 'TRACE',
          path: '/overview'
        })
      )
    ).toThrow(/invalid method/);
    expect(() =>
      decodeTunnelFrame(
        JSON.stringify({
          type: 'stream_open',
          streamId: 's1',
          clientId: 'c1',
          kind: 'rpc',
          method: 'GET',
          path: '/../etc/passwd'
        })
      )
    ).toThrow(/unsafe path/);
    expect(() =>
      decodeTunnelFrame(
        JSON.stringify({
          type: 'res_head',
          streamId: 's1',
          status: 999
        })
      )
    ).toThrow(/valid streamId\/status/);
    expect(() =>
      decodeTunnelFrame(
        JSON.stringify({
          type: 'host_facts',
          facts: {
            hostname: 'h',
            platform: 'darwin',
            arch: 'arm64',
            version: '1.0',
            kind: 'desktop',
            capabilities: ['x'.repeat(MAX_HOST_FACTS_BYTES + 10)]
          }
        })
      )
    ).toThrow(/exceeds/);
  });

  test('path parsers answer null for a malformed percent escape instead of throwing', () => {
    expect(parseTunnelRpcPath('/v2/databases/%zz/machines/m-1/rpc/x')).toBeNull();
    expect(parseTunnelStreamPath('/v2/databases/db-1/machines/%E0%A4%A/stream')).toBeNull();
    expect(parseTunnelStatusPath('/v2/databases/%/machines/m-1/status')).toBeNull();
  });

  test('size caps count encoded bytes, not UTF-16 units, on both encode and decode', () => {
    // 3 bytes each in UTF-8, 1 UTF-16 unit: under the cap by length, over it by bytes.
    const wideFacts = '\u20ac'.repeat(Math.floor(MAX_HOST_FACTS_BYTES / 2));
    const overFactsFrame: TunnelFrame = {
      type: 'host_facts',
      facts: {
        hostname: wideFacts,
        platform: 'darwin',
        arch: 'arm64',
        version: '1.0.0',
        kind: 'desktop',
        workspaces: []
      }
    };
    expect(() => encodeTunnelFrame(overFactsFrame)).toThrow(/exceeds/);
    expect(() => decodeTunnelFrame(JSON.stringify(overFactsFrame))).toThrow(/exceeds/);

    // Exact host_facts limit is accepted on both encode and decode; +1 byte is rejected.
    const baseFacts = {
      hostname: '',
      platform: 'darwin',
      arch: 'arm64',
      version: '1.0.0',
      kind: 'desktop' as const,
      workspaces: [] as Array<{ id: string; name: string; cwd: string }>
    };
    const overhead = Buffer.byteLength(JSON.stringify(baseFacts), 'utf8');
    const exactFactsFrame: TunnelFrame = {
      type: 'host_facts',
      facts: { ...baseFacts, hostname: 'a'.repeat(MAX_HOST_FACTS_BYTES - overhead) }
    };
    expect(decodeTunnelFrame(encodeTunnelFrame(exactFactsFrame))).toEqual(exactFactsFrame);
    expect(() =>
      encodeTunnelFrame({
        type: 'host_facts',
        facts: { ...baseFacts, hostname: 'a'.repeat(MAX_HOST_FACTS_BYTES - overhead + 1) }
      })
    ).toThrow(/exceeds/);

    // stream_data enforces UTF-8 byte cap on both encode and decode, accepting exact limit.
    const exactChunk: TunnelFrame = {
      type: 'stream_data',
      streamId: 's1',
      data: 'a'.repeat(MAX_TUNNEL_CHUNK_BYTES),
      encoding: 'utf8'
    };
    expect(decodeTunnelFrame(encodeTunnelFrame(exactChunk))).toEqual(exactChunk);
    expect(() =>
      encodeTunnelFrame({ ...exactChunk, data: 'a'.repeat(MAX_TUNNEL_CHUNK_BYTES + 1) })
    ).toThrow(/exceeds/);
    const wideChunk: TunnelFrame = {
      type: 'stream_data',
      streamId: 's1',
      data: '\u20ac'.repeat(Math.floor(MAX_TUNNEL_CHUNK_BYTES / 2)),
      encoding: 'utf8'
    };
    expect(() => encodeTunnelFrame(wideChunk)).toThrow(/exceeds/);
    expect(() => decodeTunnelFrame(JSON.stringify(wideChunk))).toThrow(/exceeds/);
  });

  test('tunnelStreamPath encodes optional after cursor and topic', () => {
    expect(tunnelStreamPath('db-1', 'm-1', { after: 42 })).toBe(
      '/v2/databases/db-1/machines/m-1/stream?after=42'
    );
    expect(tunnelStreamPath('db-1', 'm-1', { after: 42, topic: 'chat' })).toBe(
      '/v2/databases/db-1/machines/m-1/stream?after=42&topic=chat'
    );
    expect(tunnelStreamPath('db-1', 'm-1', { after: 0 })).toBe(
      '/v2/databases/db-1/machines/m-1/stream'
    );
    expect(tunnelStreamPath('db-1', 'm-1', { after: -1, topic: '  ' })).toBe(
      '/v2/databases/db-1/machines/m-1/stream'
    );
  });

  test('parseTunnelMachineStatus validates relay status payloads and rejects malformed ones', () => {
    const parsed = parseTunnelMachineStatus({
      online: true,
      machineId: 'm-1',
      facts: {
        hostname: 'macbook',
        platform: 'darwin',
        arch: 'arm64',
        version: '0.5.0',
        kind: 'desktop',
        capabilities: ['fs', 'git', 'agent']
      },
      connectedAt: '2026-12-18T00:00:00.000Z',
      activeStreams: 2,
      viewerCount: 1
    });
    expect(parsed.online).toBe(true);
    expect(parsed.viewerCount).toBe(1);
    expect(hasTunnelCapability(parsed.facts, 'git')).toBe(true);
    expect(hasTunnelCapability(parsed.facts, 'terminal')).toBe(false);
    expect(missingTunnelCapabilities(parsed.facts, ['fs', 'terminal'])).toEqual(['terminal']);

    const minimal = parseTunnelMachineStatus({ online: false, machineId: 'm-1', facts: null });
    expect(minimal).toEqual({
      online: false,
      machineId: 'm-1',
      facts: null,
      connectedAt: null,
      activeStreams: 0,
      viewerCount: 0
    });
    expect(hasTunnelCapability(minimal.facts, 'fs')).toBe(false);
    expect(missingTunnelCapabilities(minimal.facts, ['fs'])).toEqual(['fs']);

    expect(() => parseTunnelMachineStatus(null)).toThrow(/must be an object/);
    expect(() => parseTunnelMachineStatus({ online: 'yes', machineId: 'm-1' })).toThrow(/online/);
    expect(() => parseTunnelMachineStatus({ online: true, machineId: '' })).toThrow(/machineId/);
    expect(() =>
      parseTunnelMachineStatus({ online: true, machineId: 'm-1', activeStreams: -1 })
    ).toThrow(/activeStreams/);
    expect(() =>
      parseTunnelMachineStatus({
        online: true,
        machineId: 'm-1',
        facts: { hostname: 'h', platform: 'linux', arch: 'x64', version: '1', kind: 'bogus' }
      })
    ).toThrow(/kind/);
  });
});

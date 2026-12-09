import { serverHttpDefaults } from '@constructive-io/graphql-types';
import { svcCache } from '@pgpmjs/server-utils';
import { once } from 'events';
import { graphileCache } from 'graphile-cache';
import type { AddressInfo } from 'net';
import net from 'net';

import { Server } from '../server';

describe('HTTP keep-alive', () => {
  let server: Server | undefined;

  const listen = async (http?: { keepAliveTimeoutMs?: number }) => {
    server = new Server({
      pg: { database: 'keep_alive_test' },
      server: { host: '127.0.0.1', port: 0, ...(http && { http }) }
    });
    const httpServer = server.listen();
    await once(httpServer, 'listening');
    return httpServer;
  };

  afterEach(async () => {
    await server?.close();
    server = undefined;
    svcCache.clear();
    graphileCache.clear();
  });

  it('keeps idle connections open longer than the proxies in front of it do by default', async () => {
    const httpServer = await listen();

    expect(httpServer.keepAliveTimeout).toBe(serverHttpDefaults.keepAliveTimeoutMs);
    // Traefik, which fronts the deployed servers, pools idle connections for 90 s.
    expect(httpServer.keepAliveTimeout).toBeGreaterThan(90_000);
  });

  it('closes an idle connection after the configured time', async () => {
    const httpServer = await listen({ keepAliveTimeoutMs: 1000 });
    const { port } = httpServer.address() as AddressInfo;

    // One raw connection, as a proxy's pool holds it: Node's own HTTP client
    // would read the Keep-Alive header and give the connection up by itself.
    const socket = net.connect(port, '127.0.0.1');
    await once(socket, 'connect');
    const responded = once(socket, 'data');
    socket.write('GET /healthz HTTP/1.1\r\nHost: localhost\r\n\r\n');
    expect(String((await responded)[0])).toMatch(/^HTTP\/1\.1 200 /);

    const started = Date.now();
    socket.resume();
    await once(socket, 'close');
    const idleFor = Date.now() - started;

    // Node closes up to a second after the timeout.
    expect(idleFor).toBeGreaterThanOrEqual(900);
    expect(idleFor).toBeLessThan(4000);
  });
});

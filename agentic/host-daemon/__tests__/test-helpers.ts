import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { encodeTunnelFrame } from '@constructive-db/machine-protocol';
import { type WebSocket, WebSocketServer } from 'ws';

export async function until<T>(read: () => Promise<T | undefined | false>): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out');
}

/** A relay that answers each dial with `status`: 101 accepts the host, 0 leaves it hanging, anything else refuses it. */
export async function startRelay(answer?: (dial: number) => number) {
  const server = http.createServer();
  const sockets = new WebSocketServer({ noServer: true });
  const relay = {
    status: 101,
    /** The secret of every dial, in order. */
    dials: [] as string[],
    socket: null as WebSocket | null,
    url: '',
    close: async () => {
      relay.socket?.terminate();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    relay.dials.push(String(req.headers.authorization).replace('Bearer ', ''));
    const status = answer ? answer(relay.dials.length) : relay.status;
    if (status === 0) return void socket.resume().on('end', () => socket.destroy());
    if (status !== 101) {
      socket.end(`HTTP/1.1 ${status} Nope\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      relay.socket = ws;
      ws.send(
        encodeTunnelFrame({
          type: 'enrolled',
          machineId: 'm',
          principalId: 'p',
          credential: 'lane',
          expiresAt: Math.floor(Date.now() / 1000) + 900,
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  relay.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return relay;
}

import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  decodeTunnelFrame,
  encodeTunnelFrame,
  type TunnelFrame,
  type TunnelHostFacts,
} from '@constructive-db/machine-protocol';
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
    /** Named to the host as the machine's owner; undefined names nobody. */
    ownerId: 'owner' as string | undefined,
    facts: undefined as TunnelHostFacts | undefined,
    /** The secret of every dial, in order. */
    dials: [] as string[],
    socket: null as WebSocket | null,
    url: '',
    /** Passes a call of `clientId` to the host. A stream is cancelled once it is open. */
    call: async (
      clientId: string,
      method: string,
      path: string,
      { body, kind = 'rpc' }: { body?: object; kind?: 'rpc' | 'sse' } = {},
    ): Promise<{ status: number; text: string }> => {
      const { socket } = relay;
      const streamId = randomUUID();
      const answer = { status: 0, text: '' };
      return new Promise((resolve, reject) => {
        const read = (raw: Buffer) => {
          const frame = decodeTunnelFrame(raw.toString());
          if (!('streamId' in frame) || frame.streamId !== streamId) return;
          if (frame.type === 'res_head') answer.status = frame.status;
          if (frame.type === 'stream_data') answer.text += frame.data;
          if (frame.type === 'stream_reset') reject(new Error(frame.message));
          if (kind === 'sse' && answer.status === 200) {
            socket!.send(encodeTunnelFrame({ type: 'stream_cancel', streamId }));
          } else if (frame.type !== 'stream_end') {
            return;
          }
          socket!.off('message', read);
          resolve(answer);
        };
        socket!.on('message', read);
        socket!.send(
          encodeTunnelFrame({
            type: 'stream_open',
            streamId,
            clientId,
            kind,
            method,
            path,
            ...(body ? { body: JSON.stringify(body), encoding: 'utf8' } : {}),
          }),
        );
      });
    },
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
      ws.on('message', (raw) => {
        const frame: TunnelFrame = decodeTunnelFrame(raw.toString());
        if (frame.type === 'host_facts') relay.facts = frame.facts;
      });
      ws.send(
        encodeTunnelFrame({
          type: 'enrolled',
          machineId: 'm',
          principalId: 'p',
          ...(relay.ownerId ? { ownerId: relay.ownerId } : {}),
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

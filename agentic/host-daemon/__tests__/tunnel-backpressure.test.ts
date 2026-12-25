import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

import {
  decodeTunnelFrame,
  encodeTunnelFrame,
  type TunnelFrame,
} from '@constructive-db/machine-protocol';
import { WebSocket, WebSocketServer } from 'ws';

import { ConstructiveTunnelTransport } from '../src/tunnel-transport';
import type { HostFacts } from '../src/types';

const MIB = 1024 * 1024;

jest.setTimeout(30_000);

let cleanup: Array<() => unknown> = [];

afterEach(async () => {
  for (const step of cleanup.reverse()) await step();
  cleanup = [];
});

const until = async (what: string, done: () => boolean): Promise<void> => {
  const deadline = Date.now() + 20_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const listen = async (server: http.Server): Promise<string> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

/** A host whose uplink is stuck until `resume()`, in front of the given daemon. */
async function stuckUplink(daemon: http.RequestListener) {
  const relay = http.createServer();
  const wss = new WebSocketServer({ server: relay });
  const connected = new Promise<WebSocket>((resolve) => wss.on('connection', resolve));
  const transport = new ConstructiveTunnelTransport({
    relayUrl: await listen(relay),
    databaseId: 'db',
    machineId: 'm',
    enrollmentToken: 'enroll',
    daemonBaseUrl: await listen(http.createServer(daemon)),
    daemonToken: 'd',
    getFacts: () => ({}) as HostFacts,
  });
  transport.start();
  cleanup.push(() => transport.stop());

  const link = await connected;
  const frames: TunnelFrame[] = [];
  link.on('message', (raw) => frames.push(decodeTunnelFrame(raw.toString())));
  const linkSocket = (link as unknown as { _socket: Socket })._socket;
  linkSocket.pause();
  const uplink = (transport as unknown as { ws: WebSocket }).ws;
  return {
    frames,
    uplink,
    open: (streamId: string, path: string) =>
      link.send(
        encodeTunnelFrame({
          type: 'stream_open',
          streamId,
          clientId: 'c',
          kind: 'rpc',
          method: 'GET',
          path,
        }),
      ),
    resume: () => linkSocket.resume(),
  };
}

const answer = (res: http.ServerResponse, bytes: number) => {
  res.writeHead(200, { 'content-type': 'application/octet-stream' });
  res.end(Buffer.alloc(bytes, 'x'));
};

it('stops reading an answer while the uplink is stuck, then sends all of it', async () => {
  const host = await stuckUplink((_req, res) => answer(res, 16 * MIB));
  host.open('s', '/big');
  await until('a backlog', () => host.uplink.bufferedAmount > 4 * MIB);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(host.uplink.bufferedAmount).toBeLessThan(6 * MIB);

  host.resume();
  await until('the end', () => host.frames.some((frame) => frame.type === 'stream_end'));
  const received = host.frames.reduce(
    (sum, frame) =>
      sum + (frame.type === 'stream_data' ? Buffer.from(frame.data, 'base64').length : 0),
    0,
  );
  expect(received).toBe(16 * MIB);
});

it('a call still reaches the daemon while many answers are held back', async () => {
  const seen: string[] = [];
  const host = await stuckUplink((req, res) => {
    seen.push(req.url!);
    answer(res, req.url === '/interrupt' ? 2 : 2 * MIB);
  });
  for (let i = 0; i < 48; i++) host.open(`s${i}`, '/big');
  await until('48 answers', () => seen.length === 48);
  await until('a backlog', () => host.uplink.bufferedAmount > 4 * MIB);
  await new Promise((resolve) => setTimeout(resolve, 300));

  host.open('stop', '/interrupt');
  await until('the interrupt', () => seen.includes('/interrupt'));
  host.resume();
  await until(
    'every answer',
    () => host.frames.filter((frame) => frame.type === 'stream_end').length === 49,
  );
});

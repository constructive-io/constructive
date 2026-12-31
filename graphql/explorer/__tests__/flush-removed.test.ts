import { graphileCache } from 'graphile-cache';
import http from 'http';
import net from 'net';

const mockQuery = jest.fn();
jest.mock('pg-cache', () => ({
  ...jest.requireActual('pg-cache'),
  disableCloseOnSignal: jest.fn(),
  getPgPool: () => ({ query: mockQuery }),
}));

jest.mock('@pgpmjs/server-utils', () => ({
  ...jest.requireActual('@pgpmjs/server-utils'),
  stopOnSignals: jest.fn(),
}));

import { GraphQLExplorer } from '../src/server';

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

const sendRequest = (
  port: number,
  method: string,
  path: string,
  host: string
): Promise<{ status?: number; body: string }> =>
  new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers: { Host: host } },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on('error', reject);
    req.end();
  });

describe('GraphQLExplorer /flush removal', () => {
  const CACHE_KEY = 'mydb.public';
  let port: number;
  let httpServer: http.Server | undefined;

  beforeAll(async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    port = await freePort();
    const listenSpy = jest.spyOn(http.Server.prototype, 'listen');
    GraphQLExplorer({ server: { host: '127.0.0.1', port } });
    httpServer = listenSpy.mock.instances[listenSpy.mock.instances.length - 1];
    listenSpy.mockRestore();
    if (httpServer && !httpServer.listening) {
      await new Promise<void>((resolve) => httpServer!.once('listening', resolve));
    }
  });

  afterAll(async () => {
    graphileCache.delete(CACHE_KEY);
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
  });

  beforeEach(() => {
    graphileCache.set(CACHE_KEY, {
      handler: (_req: any, _res: any, next: () => void) => next(),
      heapBytes: 1,
    } as any);
  });

  afterEach(() => {
    graphileCache.delete(CACHE_KEY);
  });

  it.each(['POST', 'GET'])(
    'returns 404 for %s /flush and leaves graphileCache intact',
    async (method) => {
      const res = await sendRequest(port, method, '/flush', `public.mydb.localhost:${port}`);
      expect(res.status).toBe(404);
      expect(graphileCache.get(CACHE_KEY)).toBeDefined();
    }
  );
});

// (a) again over real sockets: the network goes silent without closing
// anything, and the runner has to notice by itself.

import { encodeFrame } from '@constructive-db/machine-protocol';
import { Logger } from '@pgpmjs/logger';
import http from 'http';
import net from 'net';
import { WebSocketServer } from 'ws';

import { MachineRunner, MachineRunnerOptions, RunnerAlert } from '../src';

const listen = (server: net.Server) =>
  new Promise<number>(resolve =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port))
  );

const until = async (done: () => boolean) => {
  for (let i = 0; i < 300 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  expect(done()).toBe(true);
};

const boot = (port: number, options: Partial<MachineRunnerOptions> = {}) => {
  const alerts: RunnerAlert[] = [];
  const runner = new MachineRunner({
    enrollments: [{ machineId: 'm', relayUrl: `ws://127.0.0.1:${port}`, token: 't', database: 'd' }],
    policy: { allowedCommands: [], cwd: process.cwd() },
    logger: new Logger('runner-half-open'),
    reconnectInitialMs: 10,
    reconnectMaxMs: 40,
    handshakeTimeoutMs: 100,
    pingIntervalMs: 20,
    livenessTimeoutMs: 80,
    alertAfterMs: 300,
    onAlert: alert => alerts.push(alert),
    ...options
  });
  runner.start();
  return { runner, alerts };
};

it('drops a half-open socket and reconnects when the network returns', async () => {
  const relayServer = http.createServer();
  const relay = new WebSocketServer({ server: relayServer });
  let enrollments = 0;
  relay.on('connection', socket => {
    enrollments += 1;
    socket.send(encodeFrame({
      type: 'enrolled',
      machineId: 'm',
      principalId: 'p',
      credential: 'short-lived',
      expiresAt: Math.floor(Date.now() / 1000) + 900
    }));
  });
  const relayPort = await listen(relayServer);

  let silent = false;
  const sockets = new Set<net.Socket>();
  const proxy = net.createServer(client => {
    const upstream = net.connect(relayPort, '127.0.0.1');
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => {});
    }
    client.on('data', chunk => silent || upstream.write(chunk));
    upstream.on('data', chunk => silent || client.write(chunk));
  });
  const { runner, alerts } = boot(await listen(proxy));
  await until(() => runner.runners[0].health.state === 'connected');

  silent = true;
  await until(() => alerts.length === 1);
  expect(runner.runners[0].health.state).toBe('degraded');

  silent = false;
  await until(() => runner.runners[0].health.state === 'connected');
  expect(enrollments).toBeGreaterThan(1);

  runner.stop();
  for (const socket of sockets) socket.destroy();
  for (const socket of relay.clients) socket.terminate();
  await new Promise(resolve => proxy.close(resolve));
  await new Promise(resolve => relayServer.close(resolve));
});

it('reads the HTTP status of a refused upgrade', async () => {
  let dials = 0;
  const server = http.createServer();
  server.on('upgrade', (_request, socket) => {
    dials += 1;
    socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
  });
  const { runner, alerts } = boot(await listen(server));

  await until(() => runner.runners[0].health.state === 'fatal');
  expect(dials).toBe(2);
  expect(alerts[0].detail).toContain('HTTP 401');

  runner.stop();
  await new Promise(resolve => server.close(resolve));
});

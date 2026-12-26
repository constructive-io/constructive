import { once } from 'events';
import fs from 'fs';
import http from 'http';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { setTimeout as delay } from 'timers/promises';

import { createWebhookAlertSink, RunnerAlertConfig } from '../src/alert';
import { writeEnrollment } from '../src/cli';
import { loadRunnerConfig, parseRunnerConfig, RunnerConfig } from '../src/config';
import { bootMachineRunner } from '../src/run';
import { MachineRunner, RunnerAlert } from '../src/runner';

const alert: RunnerAlert = { machineId: 'm-1', state: 'degraded', since: 1, layer: 'dns', detail: 'resolver offline' };
const alertConfig: RunnerAlertConfig = {
  webhookUrl: 'https://webhook.test/runner',
  headers: { Authorization: 'Bearer test', 'content-type': 'text/plain' },
  timeoutMs: 1_000
};
const config: RunnerConfig = {
  enrollments: [{ machineId: 'm-1', relayUrl: 'wss://relay.test', token: 'fake-token', database: 'db-1' }],
  policy: { allowedCommands: [], cwd: '/tmp' }
};

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'machine-runner-alert-')); });
afterEach(() => fs.rmSync(dir, { force: true, recursive: true }));

it('parses and keeps alert config across enrollment without requiring an alert', () => {
  expect(parseRunnerConfig(config)).not.toHaveProperty('alert');
  expect(parseRunnerConfig({ ...config, alert: alertConfig }).alert).toEqual(alertConfig);
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({ ...config, alert: alertConfig }));
  writeEnrollment(configPath, { ...config.enrollments[0], machineId: 'm-2' }, config.policy);
  expect(loadRunnerConfig(configPath).alert).toEqual(alertConfig);
});

it.each([
  [null, /'alert'/],
  [{}, /webhookUrl/],
  [{ webhookUrl: '' }, /webhookUrl/],
  [{ webhookUrl: 'file:///tmp/alert' }, /webhookUrl/],
  [{ webhookUrl: 'https://user:password@webhook.test' }, /webhookUrl/],
  [{ ...alertConfig, headers: [] }, /alert.headers/],
  [{ ...alertConfig, headers: { Authorization: 'a\nbc' } }, /alert.headers/],
  [{ ...alertConfig, timeoutMs: 0 }, /alert.timeoutMs/]
])('rejects invalid alert config', (raw, error) => {
  expect(() => parseRunnerConfig({ ...config, alert: raw })).toThrow(error);
});

it('posts the alert JSON with configured headers, no redirect and a timeout signal', async () => {
  const fetch = jest.fn<ReturnType<typeof globalThis.fetch>, Parameters<typeof globalThis.fetch>>()
    .mockResolvedValue(new Response(null, { status: 204 }));
  await expect(createWebhookAlertSink(alertConfig, { fetch })(alert)).resolves.toEqual({ ok: true, status: 204 });
  expect(fetch).toHaveBeenCalledTimes(1);
  const [[url, init]] = fetch.mock.calls;
  expect(String(url)).toBe(alertConfig.webhookUrl);
  expect(init).toMatchObject({ method: 'POST', redirect: 'manual', signal: expect.any(AbortSignal) });
  expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test');
  expect(JSON.parse(String(init?.body))).toEqual({ ...alert, sinceIso: '1970-01-01T00:00:00.001Z' });
});

it.each([
  ['https://example.com/hook', true],
  ['http://127.0.0.1:8080/hook', true],
  ['http://localhost/hook', true],
  ['http://[::1]/hook', true],
  ['http://example.com/hook', false],
  ['http://localhost.example.com/hook', false]
])('enforces webhook transport for %s in both config and direct delivery', async (webhookUrl, allowed) => {
  const alertConfig = { webhookUrl };
  const fetch = jest.fn().mockResolvedValue(new Response(null, { status: 204 }));
  const sink = createWebhookAlertSink(alertConfig, { fetch });
  const parse = () => parseRunnerConfig({ ...config, alert: alertConfig });
  if (allowed) {
    expect(parse().alert).toEqual(alertConfig);
    await expect(sink(alert)).resolves.toEqual({ ok: true, status: 204 });
    expect(fetch).toHaveBeenCalledTimes(1);
  } else {
    expect(parse).toThrow(/alert.webhookUrl.*must use https/);
    await expect(sink(alert)).resolves.toMatchObject({ ok: false, error: expect.stringContaining('must use https') });
    expect(fetch).not.toHaveBeenCalled();
  }
});

it('reports HTTP and network failures without leaking response bodies or raw fetch errors', async () => {
  const logger = { warn: jest.fn() };
  const fetch = jest.fn()
    .mockResolvedValueOnce(new Response('private response', { status: 503 }))
    .mockRejectedValueOnce(new Error('private URL'));
  const sink = createWebhookAlertSink(alertConfig, { fetch, logger });
  await expect(sink(alert)).resolves.toEqual({ ok: false, error: 'HTTP 503', status: 503 });
  await expect(sink(alert)).resolves.toEqual({ ok: false, error: 'request failed' });
  expect(logger.warn.mock.calls.flat().join(' ')).not.toContain('private');
  expect(logger.warn).toHaveBeenCalledTimes(2);
});

const listen = async (server: http.Server): Promise<number> => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
};

const close = async (server: http.Server): Promise<void> => {
  if (!server.listening) return;
  await new Promise<void>(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
};

it('times out when the webhook server never replies', async () => {
  const server = http.createServer(() => undefined);
  try {
    const port = await listen(server);
    const sink = createWebhookAlertSink({ webhookUrl: `http://127.0.0.1:${port}`, timeoutMs: 50 });
    await expect(sink(alert)).resolves.toEqual({ ok: false, error: 'request timed out' });
  } finally {
    await close(server);
  }
});

it.each(['config', 'environment'])('ships the five-minute degraded alert from the daemon to a local webhook (%s)', async source => {
  const webhook = http.createServer(async (req, res) => {
    let received = '';
    for await (const chunk of req) received += chunk;
    res.writeHead(204).end();
    webhook.emit('delivery', { body: received, method: req.method, headers: req.headers });
  });
  const relay = http.createServer((_req, res) => res.writeHead(503).end());
  const previous = process.env.MACHINE_RUNNER_ALERT_WEBHOOK_URL;
  let runner: MachineRunner | undefined;
  try {
    const port = await listen(webhook);
    const relayPort = await listen(relay);
    const webhookUrl = `http://127.0.0.1:${port}/alerts`;
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify({
      ...config,
      enrollments: [{ ...config.enrollments[0], relayUrl: `ws://127.0.0.1:${relayPort}` }],
      ...(source === 'config' ? { alert: { webhookUrl } } : {})
    }));
    process.env.MACHINE_RUNNER_ALERT_WEBHOOK_URL = source === 'config'
      ? 'http://127.0.0.1:1/unused'
      : webhookUrl;

    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const observe = jest.fn();
    webhook.on('delivery', observe);
    runner = bootMachineRunner(['--config', configPath]);
    for (let i = 0; i < 100 && runner.runners[0].health.state !== 'degraded'; i++) await delay(5);
    expect(runner.runners[0].health.state).toBe('degraded');
    await jest.advanceTimersByTimeAsync(299_999);
    expect(observe).not.toHaveBeenCalled();
    const delivery = once(webhook, 'delivery', { signal: AbortSignal.timeout(2_000) });
    await jest.advanceTimersByTimeAsync(1);
    const [{ body, method, headers }] = await delivery;
    expect(method).toBe('POST');
    expect(headers['content-type']).toBe('application/json');
    expect(JSON.parse(body)).toMatchObject({
      machineId: 'm-1',
      state: 'degraded',
      since: expect.any(Number),
      sinceIso: expect.any(String),
      layer: 'endpoint',
      detail: expect.stringContaining('HTTP 503')
    });
    expect(observe).toHaveBeenCalledTimes(1);
  } finally {
    runner?.stop();
    jest.useRealTimers();
    if (previous === undefined) delete process.env.MACHINE_RUNNER_ALERT_WEBHOOK_URL;
    else process.env.MACHINE_RUNNER_ALERT_WEBHOOK_URL = previous;
    await Promise.all([close(relay), close(webhook)]);
  }
});

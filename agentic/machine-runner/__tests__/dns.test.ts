import { execFileSync } from 'child_process';
import { LookupAddress } from 'dns';
import { once } from 'events';
import fs from 'fs';
import https from 'https';
import { AddressInfo, LookupFunction } from 'net';
import os from 'os';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';

import { createResilientLookup, DnsFallbackCache, flushDnsCache, ResilientLookup } from '../src/dns';

const ipv4 = { address: '127.0.0.1', family: 4 };
const failure = Object.assign(new Error('system resolver unavailable'), { code: 'EAI_AGAIN' });
const flushed = { flushed: true, adminRequired: false, detail: 'flushed' };
const denied = { flushed: false, adminRequired: true, detail: 'administrator privileges required' };

function lookupOne(lookup: ResilientLookup, hostname: string, family = 0): Promise<LookupAddress> {
  return new Promise((resolve, reject) => lookup(hostname, family, (err, address, resolvedFamily) => {
    if (err) reject(err);
    else resolve({ address, family: resolvedFamily });
  }));
}

function lookupAll(lookup: ResilientLookup, hostname: string): Promise<LookupAddress[]> {
  return new Promise((resolve, reject) => lookup(hostname, { all: true }, (err, addresses) => {
    if (err) reject(err);
    else resolve(addresses);
  }));
}

it('flushes the macOS cache and handles unsupported platforms without running commands', async () => {
  const runCommand = jest.fn().mockResolvedValue(undefined);
  await expect(flushDnsCache({ platform: 'darwin', runCommand }))
    .resolves.toMatchObject({ flushed: true, adminRequired: false });
  expect(runCommand.mock.calls).toEqual([
    ['dscacheutil', ['-flushcache']],
    ['killall', ['-HUP', 'mDNSResponder']]
  ]);
  runCommand.mockClear();
  await expect(flushDnsCache({ platform: 'win32', runCommand }))
    .resolves.toMatchObject({ flushed: false, adminRequired: false });
  expect(runCommand).not.toHaveBeenCalled();
});

it('flushes Linux DNS with resolvectl and falls back only when the binary is missing', async () => {
  const runCommand = jest.fn().mockResolvedValue(undefined);
  await expect(flushDnsCache({ platform: 'linux', runCommand })).resolves.toMatchObject({ flushed: true });
  expect(runCommand.mock.calls).toEqual([['resolvectl', ['flush-caches']]]);
  runCommand.mockClear();
  runCommand.mockRejectedValueOnce(Object.assign(new Error('missing executable'), { code: 'ENOENT' }));
  await expect(flushDnsCache({ platform: 'linux', runCommand })).resolves.toMatchObject({ flushed: true });
  expect(runCommand.mock.calls).toEqual([
    ['resolvectl', ['flush-caches']],
    ['systemd-resolve', ['--flush-caches']]
  ]);
});

it.each([
  Object.assign(new Error('failed'), { code: 'EPERM' }),
  Object.assign(new Error('failed'), { code: 'EACCES' }),
  Object.assign(new Error('failed'), { stderr: 'Interactive authentication required.' }),
  new Error('Operation not permitted')
])('reports that a denied Linux flush needs an admin (%s)', async error => {
  const runCommand = jest.fn().mockRejectedValue(error);
  await expect(flushDnsCache({ platform: 'linux', runCommand }))
    .resolves.toMatchObject({ flushed: false, adminRequired: true, detail: expect.stringContaining('resolvectl') });
  expect(runCommand).toHaveBeenCalledTimes(1);
});

it('reports a partial macOS flush rather than claiming the resolver was reset', async () => {
  const runCommand = jest.fn().mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('mDNSResponder: Permission denied'));
  await expect(flushDnsCache({ platform: 'darwin', runCommand })).resolves.toMatchObject({
    flushed: false, adminRequired: true, detail: expect.stringContaining('Permission denied')
  });
});

it('records a DNS answer and flushes and retries once on failure', async () => {
  const lookup = jest.fn<ReturnType<LookupFunction>, Parameters<LookupFunction>>()
    .mockImplementationOnce((_host, _options, cb) => cb(failure, ''))
    .mockImplementationOnce((_host, options, cb) => cb(null, options.all ? [ipv4] : ipv4.address, 4));
  const cache = new DnsFallbackCache({ now: () => 100 });
  const flush = jest.fn().mockResolvedValue(flushed);
  const onEvent = jest.fn();
  const resilient = createResilientLookup({ lookup, cache, flush, onEvent });
  await expect(lookupAll(resilient, 'relay.test')).resolves.toEqual([ipv4]);
  expect(lookup.mock.calls.map(([host, options]) => [host, options])).toEqual([
    ['relay.test', { all: true }], ['relay.test', { all: true }]
  ]);
  expect(onEvent).toHaveBeenCalledWith({ type: 'flush', hostname: 'relay.test', result: flushed });
  expect(cache.get('RELAY.TEST')).toEqual({ ...ipv4, recordedAt: 100 });
});

it('returns all cached addresses to Happy Eyeballs in DNS order, filtered by requested family', async () => {
  const ipv6 = { address: '::1', family: 6 };
  const laterIpv4 = { address: '127.0.0.2', family: 4 };
  const addresses = [ipv6, ipv4, laterIpv4];
  const lookup = jest.fn<ReturnType<LookupFunction>, Parameters<LookupFunction>>()
    .mockImplementationOnce((_host, _options, cb) => cb(null, addresses))
    .mockImplementation((_host, _options, cb) => cb(failure, ''));
  const resilient = createResilientLookup({ lookup, flush: async () => denied });

  await expect(lookupAll(resilient, 'relay.test')).resolves.toEqual(addresses);
  await expect(lookupAll(resilient, 'relay.test')).resolves.toEqual(addresses);
  const v4Only = new Promise<LookupAddress[]>((resolve, reject) =>
    resilient('relay.test', { all: true, family: 'IPv4' }, (err, records) => {
      if (err) reject(err);
      else resolve(records);
    })
  );
  await expect(v4Only).resolves.toEqual([ipv4, laterIpv4]);
  await expect(lookupOne(resilient, 'relay.test', 4)).resolves.toEqual(ipv4);
});

it('shares an in-flight flush, rate limits later failures, and uses only a fresh same-host, same-family fallback', async () => {
  let now = 100;
  const lookup: LookupFunction = (_host, _options, cb) => cb(failure, '');
  const flush = jest.fn().mockResolvedValue(denied);
  const onEvent = jest.fn();
  const cache = new DnsFallbackCache({ now: () => now, ttlMs: 120_000 });
  cache.record('relay.test', ipv4);
  const resilient = createResilientLookup({ lookup, flush, onEvent, cache, now: () => now });
  await expect(Promise.all([lookupOne(resilient, 'relay.test', 4), lookupAll(resilient, 'relay.test')]))
    .resolves.toEqual([ipv4, [ipv4]]);
  await expect(lookupOne(resilient, 'another.test')).rejects.toBe(failure);
  await expect(lookupOne(resilient, 'relay.test', 6)).rejects.toBe(failure);
  expect(flush).toHaveBeenCalledTimes(1);
  expect(onEvent).toHaveBeenCalledWith({ type: 'flush', hostname: 'relay.test', result: denied });
  expect(onEvent).toHaveBeenCalledWith({
    type: 'fallback', hostname: 'relay.test', record: { ...ipv4, recordedAt: 100 }
  });
  now += 120_000;
  await expect(lookupOne(resilient, 'relay.test')).rejects.toBe(failure);
  expect(flush).toHaveBeenCalledTimes(2);
});

it('reconnects over WSS to a cached IP with the original SNI and rejects a hostname mismatch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-dns-tls-'));
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  let server: https.Server | undefined;
  let relay: WebSocketServer | undefined;
  const clients: WebSocket[] = [];
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile,
      '-days', '1', '-subj', '/CN=relay.test', '-addext', 'subjectAltName=DNS:relay.test'
    ], { stdio: 'ignore', timeout: 3_000 });
    const cert = fs.readFileSync(certFile);
    server = https.createServer({ key: fs.readFileSync(keyFile), cert });
    relay = new WebSocketServer({ server });
    const names: string[] = [];
    server.on('secureConnection', socket => {
      names.push((socket as typeof socket & { servername: string }).servername);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    let outage = false;
    const cache = new DnsFallbackCache();
    const onEvent = jest.fn();
    const lookup = createResilientLookup({
      lookup: (_host, options, cb) => {
        if (outage) cb(failure, '');
        else if (options.all) cb(null, [ipv4]);
        else cb(null, ipv4.address, ipv4.family);
      },
      cache,
      onEvent,
      flush: async () => flushed
    });
    const dial = (host: string) => {
      const client = new WebSocket(`wss://${host}:${port}`, { ca: cert, lookup, handshakeTimeout: 1_000 });
      clients.push(client);
      return once(client, 'open');
    };
    await dial('relay.test');
    expect(cache.get('relay.test')).toMatchObject(ipv4);
    cache.record('different.test', ipv4);
    outage = true;
    await dial('relay.test');
    await expect(dial('different.test')).rejects.toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    expect(names).toContain('relay.test');
    for (const hostname of ['relay.test', 'different.test']) {
      expect(onEvent).toHaveBeenCalledWith({
        type: 'fallback', hostname, record: { ...ipv4, recordedAt: expect.any(Number) }
      });
    }
  } finally {
    for (const client of clients) client.terminate();
    for (const socket of relay?.clients ?? []) socket.terminate();
    if (relay) await new Promise<void>(resolve => relay.close(() => resolve()));
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

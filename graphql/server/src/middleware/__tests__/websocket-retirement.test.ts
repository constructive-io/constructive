import { EventEmitter } from 'events';
import express from 'express';
import type { GraphileCacheEntry } from 'graphile-cache';
import { cacheEvents } from 'graphile-cache';
import { IncomingMessage } from 'http';
import { Socket } from 'net';
import { PassThrough } from 'stream';

import {
  closeRetiredSockets,
  forwardWebSocketUpgrade,
  rememberWebSocket,
  routeWebSocketUpgrade,
  SERVICE_RESTART_CLOSE_CODE
} from '../websocket';

/** A cached handler whose server accepts upgrades. */
const handler = (): { entry: GraphileCacheEntry; upgrades: jest.Mock } => {
  const upgrades = jest.fn();
  const httpServer = new EventEmitter();
  httpServer.on('upgrade', upgrades);
  return { entry: { httpServer } as unknown as GraphileCacheEntry, upgrades };
};

/** Route one upgrade through Express to `entry`, as the server does. */
const upgrade = (entry: GraphileCacheEntry): { req: IncomingMessage; socket: PassThrough; written: () => string } => {
  const socket = new PassThrough();
  const chunks: Buffer[] = [];
  socket.on('data', (chunk: Buffer) => chunks.push(chunk));
  const req = new IncomingMessage(socket as unknown as Socket);
  req.method = 'GET';
  req.url = '/graphql';
  const app = express();
  app.use((request, response) => {
    forwardWebSocketUpgrade(request, response, entry);
  });
  routeWebSocketUpgrade(app, req, socket, Buffer.alloc(0));
  return { req, socket, written: () => Buffer.concat(chunks).toString() };
};

const retire = (entry: GraphileCacheEntry): void => {
  cacheEvents.emitEviction({ key: 'api.example.test', reason: 'manual', entry });
};

describe('retiring a handler with open WebSockets', () => {
  it('closes its subscribed sockets with 1012 and ends the others', () => {
    const { entry, upgrades } = handler();
    const subscribed = upgrade(entry);
    const idle = upgrade(entry);
    expect(upgrades).toHaveBeenCalledTimes(2);
    const webSocket = { close: jest.fn() };
    rememberWebSocket(subscribed.req, webSocket);

    retire(entry);

    expect(webSocket.close).toHaveBeenCalledWith(SERVICE_RESTART_CLOSE_CODE, 'Service Restart');
    expect(subscribed.socket.destroyed).toBe(false);
    expect(idle.socket.destroyed).toBe(true);
  });

  it('leaves the sockets of other handlers open', () => {
    const retired = handler();
    const kept = handler();
    const onRetired = upgrade(retired.entry);
    const onKept = upgrade(kept.entry);
    const retiredSocket = { close: jest.fn() };
    const keptSocket = { close: jest.fn() };
    rememberWebSocket(onRetired.req, retiredSocket);
    rememberWebSocket(onKept.req, keptSocket);

    retire(retired.entry);

    expect(retiredSocket.close).toHaveBeenCalledTimes(1);
    expect(keptSocket.close).not.toHaveBeenCalled();
    expect(onKept.socket.destroyed).toBe(false);
  });

  it('forgets sockets that closed on their own', async () => {
    const { entry } = handler();
    const { req, socket } = upgrade(entry);
    const webSocket = { close: jest.fn() };
    rememberWebSocket(req, webSocket);
    socket.destroy();
    await new Promise(resolve => setImmediate(resolve));

    expect(closeRetiredSockets(entry)).toBe(0);
    expect(webSocket.close).not.toHaveBeenCalled();
  });

  it('refuses an upgrade that reaches a handler already being retired', () => {
    const { entry, upgrades } = handler();
    retire(entry);

    const { written } = upgrade(entry);

    expect(upgrades).not.toHaveBeenCalled();
    expect(written()).toMatch(/^HTTP\/1\.1 503 /);
    expect(written()).toMatch(/\r\nRetry-After: 1\r\n/i);
  });

  it('refuses with 503 even once the release removed the upgrade listener', () => {
    const { entry, upgrades } = handler();
    retire(entry);
    (entry.httpServer as unknown as EventEmitter).removeListener('upgrade', upgrades);

    const { written } = upgrade(entry);

    expect(written()).toMatch(/^HTTP\/1\.1 503 /);
  });

  it('answers 404 for a live handler that does not accept upgrades', () => {
    const { entry, upgrades } = handler();
    (entry.httpServer as unknown as EventEmitter).removeListener('upgrade', upgrades);

    const { written } = upgrade(entry);

    expect(written()).toMatch(/^HTTP\/1\.1 404 /);
  });
});

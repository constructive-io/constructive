import { EventEmitter } from 'events';
import express from 'express';
import { SafeError } from 'grafast';
import type { GraphileCacheEntry } from 'graphile-cache';
import { cacheEvents } from 'graphile-cache';
import { IncomingMessage } from 'http';
import { Socket } from 'net';
import { PassThrough } from 'stream';

import {
  FORBIDDEN_CLOSE_CODE,
  forwardWebSocketUpgrade,
  routeWebSocketUpgrade,
  watchWebSocketCredentials
} from '../websocket';

const INTERVAL = 1000;

/** Route one upgrade through Express to a handler that accepts it. */
const upgrade = (): { req: IncomingMessage; socket: PassThrough; entry: GraphileCacheEntry } => {
  const httpServer = new EventEmitter();
  httpServer.on('upgrade', () => {});
  const entry = { httpServer } as unknown as GraphileCacheEntry;
  const socket = new PassThrough();
  const req = new IncomingMessage(socket as unknown as Socket);
  req.method = 'GET';
  req.url = '/graphql';
  const app = express();
  app.use((request, response) => {
    forwardWebSocketUpgrade(request, response, entry);
  });
  routeWebSocketUpgrade(app, req, socket, Buffer.alloc(0));
  return { req, socket, entry };
};

const refused = (code: string) => new SafeError('refused', { code });

describe('re-checking the credentials of an open WebSocket', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('closes the socket with 4403 once its credentials are refused', async () => {
    const { req } = upgrade();
    const webSocket = { close: jest.fn() };
    const recheck = jest.fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(refused('UNAUTHENTICATED'));
    watchWebSocketCredentials(req, webSocket, recheck, INTERVAL);

    await jest.advanceTimersByTimeAsync(INTERVAL);
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(webSocket.close).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(INTERVAL);
    expect(recheck).toHaveBeenCalledTimes(2);
    expect(webSocket.close).toHaveBeenCalledWith(FORBIDDEN_CLOSE_CODE, 'Forbidden');

    await jest.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  it('closes the socket when the database it serves is suspended', async () => {
    const { req } = upgrade();
    const webSocket = { close: jest.fn() };
    watchWebSocketCredentials(req, webSocket, jest.fn().mockRejectedValue(refused('ACCESS_SUSPENDED')), INTERVAL);

    await jest.advanceTimersByTimeAsync(INTERVAL);
    expect(webSocket.close).toHaveBeenCalledWith(FORBIDDEN_CLOSE_CODE, 'Forbidden');
  });

  it('keeps the socket and checks again when the check fails for another reason', async () => {
    const { req } = upgrade();
    const webSocket = { close: jest.fn() };
    const recheck = jest.fn()
      .mockRejectedValueOnce(refused('SERVICE_UNAVAILABLE'))
      .mockRejectedValueOnce(new Error('connection terminated'))
      .mockResolvedValue(undefined);
    watchWebSocketCredentials(req, webSocket, recheck, INTERVAL);

    await jest.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(recheck).toHaveBeenCalledTimes(3);
    expect(webSocket.close).not.toHaveBeenCalled();
  });

  it('checks each socket once, however many subscriptions it carries', async () => {
    const { req } = upgrade();
    const webSocket = { close: jest.fn() };
    const first = jest.fn().mockResolvedValue(undefined);
    const second = jest.fn().mockResolvedValue(undefined);
    watchWebSocketCredentials(req, webSocket, first, INTERVAL);
    watchWebSocketCredentials(req, webSocket, second, INTERVAL);

    await jest.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).not.toHaveBeenCalled();
  });

  it('stops checking a socket that closed', async () => {
    const { req, socket } = upgrade();
    const recheck = jest.fn().mockResolvedValue(undefined);
    watchWebSocketCredentials(req, { close: jest.fn() }, recheck, INTERVAL);
    socket.destroy();
    await jest.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(recheck).not.toHaveBeenCalled();
  });

  it('stops checking the sockets of a retired handler', async () => {
    const { req, entry } = upgrade();
    const recheck = jest.fn().mockResolvedValue(undefined);
    watchWebSocketCredentials(req, { close: jest.fn() }, recheck, INTERVAL);
    cacheEvents.emitEviction({ key: 'api.example.test', reason: 'manual', entry });
    await jest.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(recheck).not.toHaveBeenCalled();
  });

  it('does nothing for a request that was not forwarded as an upgrade', async () => {
    const req = new IncomingMessage(new PassThrough() as unknown as Socket);
    const recheck = jest.fn().mockResolvedValue(undefined);
    watchWebSocketCredentials(req, { close: jest.fn() }, recheck, INTERVAL);
    await jest.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(recheck).not.toHaveBeenCalled();
  });
});

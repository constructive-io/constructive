import { EventEmitter } from 'events';
import express from 'express';
import type { GraphileCacheEntry } from 'graphile-cache';
import { IncomingMessage } from 'http';
import { Socket } from 'net';
import { PassThrough } from 'stream';

import {
  forwardWebSocketUpgrade,
  rememberWebSocket,
  restartSubscribedSockets,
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
const upgrade = (entry: GraphileCacheEntry): { req: IncomingMessage; socket: PassThrough } => {
  const socket = new PassThrough();
  const req = new IncomingMessage(socket as unknown as Socket);
  req.method = 'GET';
  req.url = '/graphql';
  const app = express();
  app.use((request, response) => {
    forwardWebSocketUpgrade(request, response, entry);
  });
  routeWebSocketUpgrade(app, req, socket, Buffer.alloc(0));
  return { req, socket };
};

/** An upgraded socket that has subscribed. */
const subscribe = (entry: GraphileCacheEntry): { webSocket: { close: jest.Mock }; socket: PassThrough } => {
  const { req, socket } = upgrade(entry);
  const webSocket = { close: jest.fn() };
  rememberWebSocket(req, webSocket);
  return { webSocket, socket };
};

describe('restarting the subscribed sockets of a handler', () => {
  it('closes them with 1012 and leaves idle ones open', () => {
    const { entry } = handler();
    const { webSocket } = subscribe(entry);
    const idle = upgrade(entry);

    expect(restartSubscribedSockets(entry)).toBe(1);

    expect(webSocket.close).toHaveBeenCalledTimes(1);
    expect(webSocket.close).toHaveBeenCalledWith(SERVICE_RESTART_CLOSE_CODE, 'Service Restart');
    expect(idle.socket.destroyed).toBe(false);
  });

  it('leaves the sockets of other handlers open', () => {
    const interrupted = handler();
    const kept = handler();
    subscribe(interrupted.entry);
    const { webSocket } = subscribe(kept.entry);

    restartSubscribedSockets(interrupted.entry);

    expect(webSocket.close).not.toHaveBeenCalled();
  });

  it('keeps the handler accepting upgrades', () => {
    const { entry, upgrades } = handler();
    subscribe(entry);

    restartSubscribedSockets(entry);
    upgrade(entry);

    expect(upgrades).toHaveBeenCalledTimes(2);
  });

  it('closes a socket once, though it stays on record until the close completes', () => {
    const { entry } = handler();
    const { webSocket } = subscribe(entry);

    expect(restartSubscribedSockets(entry)).toBe(1);
    expect(restartSubscribedSockets(entry)).toBe(0);

    expect(webSocket.close).toHaveBeenCalledTimes(1);
  });
});

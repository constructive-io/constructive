// One host per folder. It holds a socket there: the system closes that with the
// process, however it ends, and a program in another container sees it too. A pid in
// a file has neither, and may belong to somebody else by the time it is read.

import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

import { writePrivateJson } from './private-file.js';
import type { HostTransportStatus } from './types.js';

/** Longer than a start needs between looking for another host and taking its place. */
const SETTLE_MS = 200;

export interface HostConnection {
  status: HostTransportStatus;
  detail?: string;
  /** When it became so. */
  at?: string;
  /** The process of the host. */
  pid?: number;
}

const socketFile = (dir: string) => path.join(dir, 'state', 'host.sock');
const connectionFile = (dir: string) => path.join(dir, 'state', 'connection.json');

function hostRuns(dir: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(socketFile(dir));
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    // Somebody listens behind the first two: another user, or a host too busy to answer.
    socket.once('error', (err: NodeJS.ErrnoException) => resolve(['EACCES', 'EAGAIN'].includes(err.code)));
  });
}

/** Makes this process the host of `dir` until it calls what it gets; undefined when another one is. */
export async function becomeHost(dir: string): Promise<(() => void) | undefined> {
  if (await hostRuns(dir)) return undefined;
  const file = socketFile(dir);
  const own = path.join(path.dirname(file), randomBytes(4).toString('hex'));
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const server = net.createServer((socket) => socket.destroy()).unref();
  try {
    await once(server.listen(own), 'listening');
  } catch (err) {
    throw new Error(`${dir} cannot hold a socket (${(err as Error).message}). Use a shorter path or another disk.`);
  }
  writeConnection(dir, 'connecting');
  const { ino } = fs.statSync(own);
  // Also replaces what a dead host left. Of several that found nobody, the last one stays.
  fs.renameSync(own, file);
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  if (fs.statSync(file).ino === ino) return () => void server.close();
  server.close();
  return undefined;
}

/** Leaves for other commands how this host is connected. */
export function writeConnection(dir: string, status: HostTransportStatus, detail?: string): void {
  writePrivateJson(connectionFile(dir), { status, detail, at: new Date().toISOString(), pid: process.pid });
}

export async function readConnection(dir: string): Promise<HostConnection> {
  if (!(await hostRuns(dir))) return { status: 'off' };
  return JSON.parse(fs.readFileSync(connectionFile(dir), 'utf8'));
}

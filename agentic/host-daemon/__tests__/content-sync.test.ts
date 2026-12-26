import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness } from '../src/harness';
import { type BackgroundSyncMirror, HostEngine } from '../src/host-engine';
import { startHostHttpServer } from '../src/http-server';
import type { HostChatSummary } from '../src/types';
import { until } from './test-helpers';

let dir: string;
let mirrored: string[];
let open: Array<() => Promise<void>>;

const mirror: BackgroundSyncMirror = {
  onSnapshotChanged: async ({ messages, tools }) => {
    mirrored.push(JSON.stringify([messages, tools]));
  },
};

async function start(turn: Promise<void> = Promise.resolve()) {
  const engine = new HostEngine({
    stateDir: path.join(dir, 'state'),
    harness: createScriptedHarness(async ({ prompt, callbacks }) => {
      callbacks.onToolStart({ id: `call ${prompt}`, name: 'bash', input: { command: prompt } });
      await turn;
      callbacks.onToolEnd({ id: `call ${prompt}`, output: `output of ${prompt}` });
      return { finalText: `done with ${prompt}` };
    }),
    mirror,
    initialWorkspaces: [
      { id: 'ws', cwd: dir },
      { id: 'other', cwd: os.tmpdir() },
    ],
  });
  const server = await startHostHttpServer({ controller: engine });
  open.push(async () => {
    await server.close();
    await engine.dispose();
  });
  const post = async (route: string, body: object) => {
    const response = await fetch(`${server.baseUrl}${route}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${server.token}` },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as { chat?: HostChatSummary } };
  };
  const say = (chatId: string, text: string) => post(`/chats/${chatId}/prompt`, { text });
  const settled = (chatId: string) =>
    until(async () => (await engine.getChatSnapshot(chatId))?.activeTurnId === null);
  return { engine, post, say, settled };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'content-sync-'));
  mirrored = [];
  open = [];
});

afterEach(async () => {
  for (const close of open) await close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the id of a chat', () => {
  it('is the one the client gives, and the same call again gives the same chat', async () => {
    const { engine, post } = await start();
    const id = randomUUID();
    const first = await post('/chats', { workspaceId: 'ws', id: id.toUpperCase(), title: 'one' });
    expect(first.body.chat).toMatchObject({ id, title: 'one' });
    expect(await post('/chats', { workspaceId: 'ws', id })).toEqual(first);
    expect(await engine.listChats()).toHaveLength(1);
    expect((await post('/chats', { workspaceId: 'other', id })).status).toBe(409);
    expect((await post('/chats', { workspaceId: 'ws', id: 'chat-1' })).status).toBe(400);
    expect((await post('/chats', { workspaceId: 'ws', id: 7 })).status).toBe(400);
  });

  it('is a plain uuid when the client gives none', async () => {
    const { post } = await start();
    const { body } = await post('/chats', { workspaceId: 'ws' });
    expect(body.chat!.id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });
});

describe('the content sync of a chat', () => {
  it('goes off when a chat that is there is asked for without it', async () => {
    const { post } = await start();
    const id = randomUUID();
    await post('/chats', { workspaceId: 'ws', id });
    expect((await post('/chats', { workspaceId: 'ws', id, contentSync: false })).body.chat!.contentSync).toBe(false);
    expect((await post('/chats', { workspaceId: 'ws', id, contentSync: true })).body.chat!.contentSync).toBe(false);
  });

  it('is refused off, and no chat made, by a host that cannot keep it off', async () => {
    const { engine } = await start();
    const controller = Object.assign(Object.create(engine) as HostEngine, { setChatContentSync: undefined });
    const server = await startHostHttpServer({ controller });
    open.push(() => server.close());
    const response = await fetch(`${server.baseUrl}/chats`, {
      method: 'POST',
      headers: { authorization: `Bearer ${server.token}` },
      body: JSON.stringify({ workspaceId: 'ws', contentSync: false }),
    });
    expect(response.status).toBe(501);
    expect(await engine.listChats()).toEqual([]);
  });

  it('keeps from the mirror what happens while it is off, also after a restart', async () => {
    const first = await start();
    const chat = (await first.post('/chats', { workspaceId: 'ws', contentSync: false })).body.chat!;
    expect(chat.contentSync).toBe(false);
    await first.say(chat.id, 'secret one');
    await first.settled(chat.id);
    await open.pop()!();

    const { post, say, settled } = await start();
    const on = await post(`/chats/${chat.id}/content-sync`, { enabled: true });
    expect(on.body.chat).not.toHaveProperty('contentSync');
    await say(chat.id, 'public two');
    await settled(chat.id);
    await until(async () => mirrored.at(-1)!.includes('done with public two'));

    const off = await post(`/chats/${chat.id}/content-sync`, { enabled: false });
    expect(off.body.chat!.contentSync).toBe(false);
    await say(chat.id, 'secret three');
    await settled(chat.id);
    await post(`/chats/${chat.id}/content-sync`, { enabled: true });
    await say(chat.id, 'public four');
    await settled(chat.id);
    await until(async () => mirrored.at(-1)!.includes('done with public four'));

    expect(mirrored.at(-1)).toContain('output of public four');
    expect(mirrored.join()).not.toContain('secret');
  });

  it('can be switched off, but not on, while a turn runs', async () => {
    let end = () => {};
    const { post, say, settled } = await start(new Promise((resolve) => (end = resolve)));
    const { id } = (await post('/chats', { workspaceId: 'ws' })).body.chat!;
    await say(id, 'hello');
    expect((await post(`/chats/${id}/content-sync`, { enabled: false })).status).toBe(200);
    expect((await post(`/chats/${id}/content-sync`, { enabled: true })).status).toBe(409);
    expect((await post(`/chats/${id}/content-sync`, {})).status).toBe(400);
    end();
    await settled(id);
    expect((await post(`/chats/${id}/content-sync`, { enabled: true })).status).toBe(200);
  });
});

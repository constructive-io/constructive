import http from 'node:http';
import type { AddressInfo } from 'node:net';

interface PairCall {
  query: string;
  variables: { input: { machineId: string; code: string; nextTokenHash: string } };
}

export type Answer = { status?: number; body: unknown } | 'hang up';

export const pairedWith = (ownerId: string): Answer => ({
  body: { data: { machinesHostPair: { result: ownerId } } },
});
export const refusedWith = (message: string, code?: string): Answer => ({
  body: { data: { machinesHostPair: null }, errors: [{ message, extensions: code ? { code } : {} }] },
});

/** The platform's API as a host sees it while pairing. */
export async function startPlatform() {
  const platform = {
    url: '',
    calls: [] as PairCall[],
    answer: (): Answer => pairedWith('owner'),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    platform.calls.push(JSON.parse(body));
    const answer = platform.answer();
    if (answer === 'hang up') return void req.socket.destroy();
    res.writeHead(answer.status ?? 200, { connection: 'close' });
    res.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  platform.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
  return platform;
}

/** The command the app shows; `flags` come first, and the first value of a flag counts. */
export const pairCommand = (apiUrl: string, dir: string, ...flags: string[]) => [
  'pair',
  ...flags,
  ...['--api', apiUrl],
  ...['--relay', 'ws://127.0.0.1:1'],
  ...['--database', 'db'],
  ...['--machine', 'm'],
  ...['--code', 'pair-code'],
  ...['--dir', dir],
];

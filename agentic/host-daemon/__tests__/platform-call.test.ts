import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { callPlatform } from '../src/platform-call';

let server: http.Server;
let api: string;
let answer: { status: number; body: string; headers?: http.OutgoingHttpHeaders };
let requests: Array<{ url?: string; headers: http.IncomingHttpHeaders; body: string }>;

beforeEach(async () => {
  requests = [];
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, headers: req.headers, body });
    res.writeHead(answer.status, answer.headers).end(answer.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const json = (body: unknown, status = 200) => ({ status, body: JSON.stringify(body) });
const refusal = (message: string, code?: string) =>
  json({ data: null, errors: [{ message, extensions: code ? { code } : {} }] });

test('sends a secret as a variable only, and no sign-in', async () => {
  answer = json({ data: { machinesHostOpenTask: { result: { taskRunId: 'r' } } } });
  const input = { machineId: 'm', secret: 'host-secret' };
  const result = await callPlatform(api, 'machinesHostOpenTask', input, { select: '{ taskRunId }' });
  expect(result).toEqual({ taskRunId: 'r' });
  const [{ url, headers, body }] = requests;
  const { query, variables } = JSON.parse(body);
  expect(query.replace(/\s+/g, ' ')).toBe(
    'mutation ($input: MachinesHostOpenTaskInput!) { machinesHostOpenTask(input: $input) { result { taskRunId } } }',
  );
  expect(variables).toEqual({ input });
  expect(headers.authorization).toBeUndefined();
  expect(url).toBe('/graphql');
});

test('a result may be null', async () => {
  answer = json({ data: { machinesHostSetState: { result: null } } });
  await expect(callPlatform(api, 'machinesHostSetState', {})).resolves.toBeNull();
});

test.each([
  ['a refusal', refusal('PAIRING_REFUSED', 'PAIRING_REFUSED'), 'PAIRING_REFUSED', false],
  ['a database without the function', refusal('Cannot query field "machinesHostPair" on type "Mutation".'), 'DATABASE_TOO_OLD', false],
  ['a database without its input type', refusal('Unknown type "MachinesHostPairInput".'), 'DATABASE_TOO_OLD', false],
  ['an error inside the platform', json({ errors: [{ message: 'no', extensions: { code: 'INTERNAL_SERVER_ERROR', class: 'internal' } }] }), 'INTERNAL_SERVER_ERROR', true],
  ['a lost database connection', json({ errors: [{ message: 'no', extensions: { code: 'MUTATION_OUTCOME_UNKNOWN', class: 'public' } }] }), 'MUTATION_OUTCOME_UNKNOWN', true],
  ['an unknown host', { status: 404, body: '<html></html>' }, 'UNREACHABLE', true],
  ['a rate limit', json({ error: 'slow down' }, 429), 'UNREACHABLE', true],
  ['a refusal with an error status', json({ errors: [{ message: 'no', extensions: { code: 'SUSPENDED' } }] }, 403), 'SUSPENDED', true],
  ['an empty answer', json(null), 'UNREACHABLE', true],
  ['a redirect', { status: 302, body: '', headers: { location: '/elsewhere' } }, 'UNREACHABLE', true],
] as const)('%s', async (_name, given, code, temporary) => {
  answer = given;
  const call = callPlatform(api, 'machinesHostPair', { code: 'pair-secret' });
  await expect(call).rejects.toMatchObject({ name: 'PlatformError', code, temporary });
  await expect(call).rejects.not.toThrow(/pair-secret/);
  expect(requests).toHaveLength(1);
});

test('a server that is not there', async () => {
  await expect(callPlatform('http://127.0.0.1:1/graphql', 'machinesHostPair', {})).rejects.toMatchObject({
    code: 'UNREACHABLE',
    temporary: true,
  });
});

test('ends when the caller gives up', async () => {
  answer = json({});
  const reason = new Error('stopping');
  await expect(
    callPlatform(api, 'machinesHostPair', {}, { signal: AbortSignal.abort(reason) }),
  ).rejects.toBe(reason);
});

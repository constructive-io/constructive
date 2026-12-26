import { openStore, OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { publishedApiRows } from '../../../agentic/db-tools/__tests__/fake-backend';
import { createConstructiveCli } from '../src/cli';
import { jsonArgv } from '../test-utils/argv';
import { readBinding, writeBinding } from '../test-utils/binding';
import { storeSignedIn } from '../test-utils/sessions';

const OWNER = 'b0000000-0000-4000-8000-000000000001';
const DATABASE = { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop', ownerId: OWNER };

let stash: string;
let project: string;
let savedEnv: NodeJS.ProcessEnv;
let server: http.Server;
let endpoint: string;
let ops: string[];
let codesOn: boolean;
let refusal: { code: string; context?: Record<string, unknown> };
let totpOn: boolean;
let mfaVerified: boolean;
let deleted: boolean;
let deleteStatus: number | undefined;

beforeEach(async () => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  ops = [];
  codesOn = true;
  refusal = { code: 'STEP_UP_REQUIRED', context: { attribute: 'mfa', methods: ['email_code'] } };
  totpOn = false;
  mfaVerified = false;
  deleted = false;
  deleteStatus = undefined;
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const op = /(databases|apis|getMfaStatus|verifyPassword|sendStepUpCode|verifyStepUpCode|verifyTotp|deleteDatabase|currentUser)/.exec(query)?.[1] ?? 'other';
      ops.push(op);
      const answer = (data: unknown) => res.end(JSON.stringify(data));
      res.setHeader('content-type', 'application/json');
      switch (op) {
      case 'databases':
        return answer({ data: { databases: { nodes: deleted ? [] : [{ ...DATABASE, createdAt: '2026-12-01T00:00:00Z' }] } } });
      case 'apis':
        return answer({ data: { apis: { nodes: publishedApiRows(endpoint) } } });
      case 'getMfaStatus':
        return answer({ data: { getMfaStatus: { emailMfaEnabled: codesOn, totpEnabled: totpOn } } });
      case 'verifyPassword':
        return answer({ data: { verifyPassword: { result: variables.input.password === 'pw' } } });
      case 'sendStepUpCode':
        return codesOn ? answer({ data: { sendStepUpCode: { result: 'email' } } }) : answer({ errors: [{ message: 'MFA_METHOD_NOT_ENABLED', extensions: { code: 'MFA_METHOD_NOT_ENABLED' } }] });
      case 'verifyStepUpCode':
        mfaVerified = variables.input.code === '123456';
        return answer({ data: { verifyStepUpCode: { result: mfaVerified } } });
      case 'verifyTotp':
        mfaVerified = variables.input.totpValue === '654321';
        return answer({ data: { verifyTotp: { result: mfaVerified } } });
      case 'currentUser':
        return answer({ data: { currentUser: { id: OWNER } } });
      case 'deleteDatabase':
        if (deleteStatus) {
          res.statusCode = deleteStatus;
          return res.end();
        }
        if (!mfaVerified) return answer({ data: { deleteDatabase: null }, errors: [{ message: refusal.code, path: ['deleteDatabase'], extensions: { ...refusal, class: 'public' } }] });
        deleted = true;
        return answer({ data: { deleteDatabase: { database: { id: DATABASE.id } } } });
      default:
        return answer({ data: {} });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://api.localhost:${(server.address() as AddressInfo).port}/graphql`;
  writeBinding(project, { database: DATABASE, agent: 'helper' });
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  process.env = savedEnv;
  fs.rmSync(stash, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
});

function sink() {
  let text = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      text += chunk;
      done();
    }
  });
  return { stream, text: () => text };
}

async function run(argv: string[], input?: string) {
  const stdout = sink();
  const stdin = new PassThrough();
  if (input !== undefined) stdin.end(input);
  const code = await createConstructiveCli().run(jsonArgv(argv), { stdin, stdout: stdout.stream, stderr: sink().stream, env: process.env, cwd: project });
  const out = stdout.text();
  return { code, out, json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

async function signIn() {
  const planes = ['auth', 'modules', 'agent', 'compute'].flatMap((plane) => [`--${plane}-endpoint`, endpoint]);
  expect((await run(['context', 'add', endpoint, '--name', 'dev', ...planes])).code).toBe(0);
  await run(['context', 'use', 'dev']);
  writeBinding(project, { database: DATABASE, agent: 'helper' }, 'dev');
  storeSignedIn(openStore(stash), 'dev', { userId: OWNER });
}

describe('db use', () => {
  it('binds the directory and, without a terminal, puts the id of the database alone on stdout', async () => {
    await signIn();
    writeBinding(project, {});
    const { code, out } = await run(['db', 'use', 'shop', '--yes', '--format', 'text']);
    expect(code).toBe(0);
    expect(out).toBe(`${DATABASE.id}\n`);
    const projectId = readBinding(project)!.id as string;
    expect(readBinding(project)).not.toHaveProperty('database');
    expect(openStore(stash).getProject(projectId)?.apis.find((api) => api.network === 'dev')?.app).toBe(DATABASE.id);
  });
});

describe('db delete', () => {
  it('hard-blocks non-TTY self-approval with person-required (exit 4) when CI break-glass is not set', async () => {
    await signIn();
    const blocked = await run(['db', 'delete', '--yes', '--password-stdin'], 'pw');
    expect(blocked.code).toBe(4);
    expect(blocked.json.error).toMatchObject({ code: 'person-required', userActionRequired: true, details: { destructive: true } });
    expect(blocked.json.meta.next[0].argv).not.toContain('--password-stdin');
    expect(deleted).toBe(false);
  });

  it.each<[string, { code: string; context?: Record<string, unknown> }]>([
    ['STEP_UP_REQUIRED, with email_code among its methods', { code: 'STEP_UP_REQUIRED', context: { attribute: 'mfa', methods: ['email_code'] } }]
  ])('checks the password, emails a code when the backend refuses with %s, and deletes on the run that gives it, leaving the store alone', async (_shape, stepUp) => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    refusal = stepUp;

    const plan = await run(['db', 'delete', '--dry-run']);
    expect(plan.json.data.plan.message).toMatch(/^- database {2}shop \(d0000000\), with its tables, rows and files$/m);
    expect(plan.json.data.plan.message).toContain('! This cannot be undone.');

    const first = await run(['db', 'delete', '--yes', '--password-stdin'], 'pw');
    expect(first.code).toBe(4);
    expect(first.json.error).toMatchObject({ code: 'step-up-required', userActionRequired: true });
    const [step] = first.json.meta.next;
    expect(step.argv).toContain('--code-stdin');
    expect(step.argv).not.toContain('--password-stdin');
    expect(deleted).toBe(false);

    const second = await run(['db', 'delete', '--yes', '--code-stdin'], '123456');
    expect(second.code).toBe(0);
    expect(deleted).toBe(true);
    expect(readBinding(project)).toMatchObject({ agent: 'helper', id: expect.any(String) });
    expect(readBinding(project)).not.toHaveProperty('database');
    // A platform operation only: the project entry keeps its cached link, and resolution names the phantom later.
    const projectId = readBinding(project)!.id as string;
    expect(openStore(stash).getProject(projectId)?.apis.find((api) => api.network === 'dev')?.app).toBe(DATABASE.id);
    expect(ops.filter((op) => op !== 'databases' && op !== 'currentUser' && op !== 'getMfaStatus')).toEqual(['verifyPassword', 'deleteDatabase', 'sendStepUpCode', 'verifyStepUpCode', 'deleteDatabase']);
  });

  it('supports TOTP authenticator-app step-up when email codes are disabled', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    refusal = { code: 'STEP_UP_REQUIRED', context: { attribute: 'mfa', methods: ['totp'] } };
    codesOn = false;
    totpOn = true;

    const first = await run(['db', 'delete', '--yes', '--password-stdin'], 'pw');
    expect(first.code).toBe(4);
    expect(first.json.error).toMatchObject({ code: 'step-up-required', userActionRequired: true });
    expect(first.json.error.message).toContain('authenticator app');
    expect(ops).not.toContain('sendStepUpCode');

    const second = await run(['db', 'delete', '--yes', '--code-stdin'], '654321');
    expect(second.code).toBe(0);
    expect(deleted).toBe(true);
    expect(ops).toContain('verifyTotp');
  });

  it('deletes nothing for an account without email codes or TOTP, and gives the person the step that turns them on', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    codesOn = false;
    const result = await run(['db', 'delete', '--yes', '--password-stdin'], 'pw');
    expect(result.code).toBe(4);
    expect(result.json.error).toMatchObject({ code: 'step-up-required', userActionRequired: true });
    expect(result.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1))).toEqual([
      ['mfa', 'add', 'email'],
      ['db', 'delete', '--yes', '--password-stdin', '--json']
    ]);
    expect(deleted).toBe(false);
  });

  it.each<[string[], string, string]>([
    [['totp'], 'attribute mfa, met by totp', ' Meet it with your authenticator app instead.'],
    [['sms_code'], 'attribute mfa, met by sms_code', ' Meet it with a texted code instead.'],
    [['webauthn_uv'], 'attribute mfa, met by webauthn_uv', ' Meet it with a passkey instead.'],
    [[], 'attribute mfa, met by no method for this session', '']
  ])('asks for no emailed code, deletes nothing, and ends with a next step, when the refusal offers %j', async (methods, demand, way) => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    refusal = { code: 'STEP_UP_REQUIRED', context: { attribute: 'mfa', methods } };
    const result = await run(['db', 'delete', '--yes', '--password-stdin'], 'pw');
    expect(result.code).toBe(4);
    expect(result.json.error).toMatchObject({
      code: 'step-up-required',
      message: `Deleting shop (d0000000) needs ${demand}, so nothing was deleted. This CLI can only take an emailed code for a step-up.${way}`,
      details: { serverCode: 'STEP_UP_REQUIRED' }
    });
    expect(ops.filter((op) => op !== 'databases' && op !== 'currentUser' && op !== 'getMfaStatus')).toEqual(['verifyPassword', 'deleteDatabase']);
    expect(deleted).toBe(false);
  });

  it('says a delete that ended with HTTP 503 may have been applied, and is not to be retried as is', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    deleteStatus = 503;

    const result = await run(['db', 'delete', '--yes', '--password-stdin'], 'pw');

    expect(result.json.error).toMatchObject({
      code: 'backend-error',
      retryable: false,
      message: expect.stringMatching(/HTTP 503; the change may have been applied all the same\.$/),
      hint: 'Check whether the change was applied before you retry it.'
    });
  });

  it('sends no delete when the backend does not accept the password', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    const result = await run(['db', 'delete', '--yes', '--password-stdin'], 'wrong');
    expect(result.code).toBe(4);
    expect(result.json.error.code).toBe('invalid-credentials');
    expect(ops).not.toContain('deleteDatabase');
  });
});

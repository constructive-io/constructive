import * as http from 'http';
import { AddressInfo } from 'net';

import { BackendConfig, backendFromEndpoints, contextNameFor } from '../src/backend-store';

export interface PrincipalCall {
  op: string;
  bearer?: string;
  input: any;
  query: string;
}

/** A refusal as the backend answers it: its code, and the context it sends beside it when it has one. */
interface Refusal {
  code: string;
  context?: Record<string, unknown>;
}

interface Key {
  id: string;
  secret: string;
  principalId: string;
  expiresAt: number;
  revoked: boolean;
}

interface Session {
  id: string;
  principalId: string;
  /** The key the token was minted with; revoking the key ends it. */
  keyId?: string;
  access: string;
  accessExpiresAt: number;
  refresh: string;
  revoked: boolean;
}

const DAY_MS = 24 * 3600 * 1000;
const intervalMs = (interval: any): number =>
  ((interval?.years ?? 0) * 365 + (interval?.days ?? 0)) * DAY_MS + (interval?.seconds ?? 0) * 1000;

const refusal = (code: string, context?: Record<string, unknown>): Refusal => (context ? { code, context } : { code });

/**
 * An auth plane that keeps the person's password sign-ins, principals, their
 * keys and their token sessions the way the backend does: a key needs a live
 * password sign-in (a fresh one) and is clamped to the principal's cap
 * (`updatePrincipal`'s `apiKeyMaxDuration`) and to 365 days; a mint with that
 * key gives a 15-minute access token and a refresh token, which it answers
 * whether asked for or not; revoking a key ends the tokens minted with it, and
 * deleting a principal ends its keys and tokens at once.
 */
export class FakePrincipals {
  calls: PrincipalCall[] = [];
  principals = new Map<string, { name: string; useAdminOwner: boolean; entityIds?: string[]; apiKeyMaxDurationMs?: number }>();
  /** When set, the end a new key is reported with, in place of its real end: a malformed answer. */
  keyEnd: string | undefined;
  /** The end the fake gives a minted access token, in place of its real one. */
  tokenEnd: string | undefined;
  scopes = new Map<string, any>();
  keys: Key[] = [];
  sessions: Session[] = [];
  /** Answer an op with this data instead of its normal behavior, as a server that does not confirm the change. */
  answers: Record<string, unknown> = {};
  /**
   * Answer an op with a GraphQL error code and the context beside it (or an HTTP status) instead of its normal behavior;
   * `hang` never answers, `reset` closes the connection with no answer and applies nothing, and `reset-after` applies
   * the op, then closes it.
   */
  fail: Record<string, { code: string; message?: string; context?: Record<string, unknown> } | { status: number } | 'hang' | 'reset' | 'reset-after'> = {};
  /** Delay before each answer. */
  delayMs = 0;
  /** Hold every answer of `op` until `count` requests of it have arrived, so a test can prove they were in flight together. */
  barrier: { op: string; count: number } | null = null;
  /** What the api plane's `databases` query lists; `ownerId` is whatever the test sets. */
  databases: Array<{ id: string; name: string; ownerId: string; createdAt: string }> = [];
  /** The person's bearers the api plane accepts, beside every live agent access token. */
  personBearers = new Set(['person-access-token', 'person-api-key']);
  /** The person's password, and each sign-in token with whether its session is still live. */
  password = 'pw';
  signIns = new Map<string, boolean>();
  /** The person's second factor, when they have one: a password sign-in then waits for this code, sent by email or shown by an app. */
  secondFactor: { method: 'email' | 'totp'; code: string } | null = null;
  /** The open challenges of password sign-ins that wait for the code. */
  challenges = new Set<string>();
  private n = 0;
  private waiting: Array<() => void> = [];

  private server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const op = (query.match(/\b(signIn|signOut|createPrincipal|setPrincipalScope|updatePrincipal|createApiKey|revokeApiKey|mintAccessToken|deletePrincipal|principals|currentUser|databases|sendMfaChallengeCode|completeMfaChallenge)\b/) ?? [])[1] ?? 'other';
      const bearer = req.headers.authorization?.replace(/^Bearer /, '');
      const input = variables?.input ?? {};
      this.calls.push({ op, bearer, input, query });
      if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      if (this.barrier?.op === op) await this.arrive(this.barrier.count);
      const failure = this.fail[op];
      if (failure === 'hang') return;
      if (failure === 'reset') {
        req.socket.destroy();
        return;
      }
      if (failure === 'reset-after') {
        if (!this.refuses(op, bearer, input)) this.handle(op, input, bearer, variables);
        req.socket.destroy();
        return;
      }
      if (failure && 'status' in failure) {
        res.statusCode = failure.status;
        res.end('upstream failed');
        return;
      }
      const refused = this.refuses(op, bearer, input);
      const code = failure && 'code' in failure ? failure.code : refused?.code;
      const message = failure && 'code' in failure ? (failure.message ?? code) : code;
      const context = failure && 'code' in failure ? failure.context : refused?.context;
      const answer = code ? { errors: [{ message, extensions: { code, ...(context ? { context } : {}) } }] } : { data: op in this.answers ? this.answers[op] : this.handle(op, input, bearer, variables) };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(answer));
    });
  });

  endpoint = '';

  private arrive(count: number): Promise<void> {
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      if (this.waiting.length >= count) for (const release of this.waiting.splice(0)) release();
    });
  }

  private id(prefix: string): string {
    this.n += 1;
    return `${prefix}-${this.n}`;
  }

  private liveKey(secret: string | undefined): Key | undefined {
    const key = this.keys.find((k) => k.secret === secret);
    return key && !key.revoked && key.expiresAt > Date.now() && this.principals.has(key.principalId) ? key : undefined;
  }

  /** The error the backend answers for a credential it does not accept here, if any. */
  private refuses(op: string, bearer: string | undefined, input: any): Refusal | undefined {
    const fresh = !!bearer && this.signIns.get(bearer) === true;
    const person = fresh || (!!bearer && this.personBearers.has(bearer));
    if (op === 'sendMfaChallengeCode') return this.challenges.has(input.mfaChallengeToken) ? (input.mfaMethod === this.secondFactor?.method ? undefined : refusal('MFA_METHOD_NOT_ENABLED')) : refusal('INVALID_MFA_CHALLENGE');
    if (op === 'completeMfaChallenge') return this.challenges.has(input.mfaChallengeToken) ? undefined : refusal('INVALID_MFA_CHALLENGE');
    if (op === 'databases') return person || (bearer && this.live(bearer)) ? undefined : refusal('UNAUTHENTICATED');
    if (op === 'signOut') return fresh ? undefined : refusal('UNAUTHENTICATED');
    if (op === 'createApiKey') {
      // A key needs a fresh sign-in, which the password meets.
      if (!fresh) return person ? refusal('STEP_UP_REQUIRED', { attribute: 'fresh_auth', methods: ['password'] }) : refusal('UNAUTHENTICATED');
      return input.principalId && !this.principals.has(input.principalId) ? refusal('PRINCIPAL_NOT_OWNED') : undefined;
    }
    if (['createPrincipal', 'setPrincipalScope', 'updatePrincipal', 'deletePrincipal', 'revokeApiKey', 'principals'].includes(op)) return person ? undefined : refusal('UNAUTHENTICATED');
    if (op === 'mintAccessToken') {
      if (person) return undefined;
      const key = this.liveKey(bearer);
      if (!key) return refusal('UNAUTHENTICATED');
      return key.principalId === input.principalId ? undefined : refusal('PRINCIPAL_NOT_FOUND');
    }
    return undefined;
  }

  private handle(op: string, input: any, bearer?: string, variables?: any): unknown {
    switch (op) {
    case 'principals': {
      const where = variables?.where ?? {};
      const nodes = [...this.principals]
        .filter(([id, principal]) => (!where.userId?.in || where.userId.in.includes(id)) && (!where.name?.equalTo || where.name.equalTo === principal.name))
        .map(([id, principal]) => ({ userId: id, name: principal.name }));
      return { principals: { nodes } };
    }
    case 'signIn': {
      if (input.password !== this.password) return { signIn: { result: null } };
      if (this.secondFactor) {
        const challenge = this.id('challenge');
        this.challenges.add(challenge);
        return { signIn: { result: { userId: 'person-1', accessToken: null, mfaRequired: true, mfaChallengeToken: challenge, totpEnabled: this.secondFactor.method === 'totp' } } };
      }
      const token = this.id('person-signin');
      this.signIns.set(token, true);
      return { signIn: { result: { userId: 'person-1', accessToken: token, accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(), mfaRequired: false } } };
    }
    case 'sendMfaChallengeCode':
      return { sendMfaChallengeCode: { result: true } };
    case 'completeMfaChallenge': {
      if (input.totpCode !== this.secondFactor?.code) {
        return { completeMfaChallenge: { result: { outUserId: null, accessToken: null, accessTokenExpiresAt: null, deviceApprovalRequired: null } } };
      }
      this.challenges.delete(input.mfaChallengeToken);
      const token = this.id('person-signin');
      this.signIns.set(token, true);
      return { completeMfaChallenge: { result: { outUserId: 'person-1', accessToken: token, accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(), deviceApprovalRequired: false } } };
    }
    case 'signOut':
      this.signIns.set(bearer, false);
      return { signOut: { clientMutationId: null } };
    case 'revokeApiKey': {
      const key = this.keys.find((k) => k.id === input.keyId);
      if (key) key.revoked = true;
      for (const s of this.sessions) if (key && s.keyId === key.id) s.revoked = true;
      return { revokeApiKey: { result: !!key } };
    }
    case 'createPrincipal': {
      const id = this.id('principal-user');
      this.principals.set(id, { name: input.name, useAdminOwner: input.useAdminOwner, entityIds: input.entityIds });
      return { createPrincipal: { result: id } };
    }
    case 'setPrincipalScope':
      this.scopes.set(`${input.principalId}:${input.membershipType}`, input);
      return { setPrincipalScope: { result: true } };
    case 'updatePrincipal': {
      const principal = this.principals.get(input.principalId);
      if (!principal) return { updatePrincipal: { result: false } };
      if (input.apiKeyMaxDuration) principal.apiKeyMaxDurationMs = intervalMs(input.apiKeyMaxDuration);
      return { updatePrincipal: { result: true } };
    }
    case 'createApiKey': {
      const cap = this.principals.get(input.principalId)?.apiKeyMaxDurationMs ?? Infinity;
      const ms = Math.min(input.expiresIn ? intervalMs(input.expiresIn) : 90 * DAY_MS, 365 * DAY_MS, cap);
      const key: Key = { id: this.id('key'), secret: this.id('cnc_live_sk_fake'), principalId: input.principalId, expiresAt: Date.now() + ms, revoked: false };
      this.keys.push(key);
      return { createApiKey: { result: { apiKey: key.secret, keyId: key.id, expiresAt: this.keyEnd ?? new Date(key.expiresAt).toISOString() } } };
    }
    case 'mintAccessToken': {
      const ttl = input.accessTtl?.seconds ?? 900;
      const session: Session = {
        id: this.id('session'),
        principalId: input.principalId,
        keyId: this.liveKey(bearer)?.id,
        access: this.id('cnc_live_at_fake'),
        accessExpiresAt: Date.now() + ttl * 1000,
        refresh: this.id('cnc_live_rt_fake'),
        revoked: false
      };
      this.sessions.push(session);
      return {
        mintAccessToken: {
          result: {
            accessToken: session.access,
            refreshToken: session.refresh,
            sessionId: session.id,
            principalUserId: session.principalId,
            accessExpiresAt: this.tokenEnd ?? new Date(session.accessExpiresAt).toISOString(),
            refreshExpiresAt: new Date(Date.now() + 30 * DAY_MS).toISOString()
          }
        }
      };
    }
    case 'deletePrincipal':
      if (!this.principals.delete(input.principalId)) return null;
      for (const s of this.sessions) if (s.principalId === input.principalId) s.revoked = true;
      for (const k of this.keys) if (k.principalId === input.principalId) k.revoked = true;
      return { deletePrincipal: { result: true } };
    case 'databases':
      return { databases: { nodes: this.databases } };
    case 'currentUser':
      return { currentUser: bearer && (this.personBearers.has(bearer) || this.signIns.get(bearer) === true || this.live(bearer)) ? { id: 'person-1' } : null };
    default:
      return {};
    }
  }

  /** Whether an access token would be accepted now. */
  live(access: string): boolean {
    const s = this.sessions.find((x) => x.access === access);
    return !!s && !s.revoked && s.accessExpiresAt > Date.now() && this.principals.has(s.principalId);
  }

  /** How many password sign-in sessions are still live. */
  liveSignIns(): number {
    return [...this.signIns.values()].filter(Boolean).length;
  }

  /** Whether a principal's key would be accepted now. */
  keyLive(secret: string): boolean {
    return !!this.liveKey(secret);
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.endpoint = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/graphql`;
  }

  async stop(): Promise<void> {
    for (const release of this.waiting.splice(0)) release();
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  backend(): BackendConfig {
    const ep = this.endpoint;
    return backendFromEndpoints({ api: ep, auth: ep, modules: ep, agent: ep, compute: ep });
  }

  context(): string {
    return contextNameFor(this.backend());
  }

  ops(): string[] {
    return this.calls.map((call) => call.op);
  }
}

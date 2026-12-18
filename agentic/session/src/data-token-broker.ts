import type { ActiveDataToken, DataAuthBroker as DbToolsDataAuthBroker } from '@agentic-kit/db-tools';
import { createDataTokenExpiryPolicy, type DataTokenExpiryPolicy } from '@agentic-kit/db-tools/data-token-expiry.js';

export const DATA_TOKEN_SKEW_MS = 5 * 60_000;

export type DataAuthAccount = {
  userId: string;
  email: string;
  token: string;
  expiresAt: number;
  rememberMe: boolean;
  authEndpoint?: string;
  requestOrigin?: string;
};

export type DataAuthOrigin =
  | 'sign-in'
  | 'harvest'
  | 'sign-out'
  | 'invalidate'
  | 'email-resolved'
  | 'restore';

export type DataAuthChange = { databaseId: string; origin: DataAuthOrigin; realm?: string };

export type DataAuthAccountSummary = { userId: string; email: string; expiresAt: number };

export type DataAuthState = {
  databaseId: string;
  realm?: string;
  account: DataAuthAccountSummary | null;
};

export type BrokerSnapshot = {
  databaseId: string;
  realm?: string;
  account: DataAuthAccount;
};

export type AdoptTokenInput = {
  userId: string;
  token: string;
  expiresAt: number;
  email?: string;
  rememberMe?: boolean;
  authEndpoint?: string;
  requestOrigin?: string;
  origin: DataAuthOrigin;
};

export type DataTokenBrokerOptions = {
  builderUserId?: () => string | undefined;
  realm?: () => string | undefined;
  now?: () => number;
  skewMs?: number;
  /** Overrides now and skewMs when supplied. */
  expiryPolicy?: DataTokenExpiryPolicy;
  maxRejectedTokens?: number;
};

export type DbToolsBrokerAdapterOptions = {
  requestOrigin?: () => string | undefined;
  origin?: DataAuthOrigin;
};

type DatabaseAuthState = {
  account: DataAuthAccount | null;
  builder: DataAuthAccount | null;
  rejectedTokens: string[];
};

type RealmAuthState = { generation: symbol; databases: Map<string, DatabaseAuthState> };

export function validAuthEndpoint(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

export class DataTokenBroker {
  private readonly realms = new Map<string, RealmAuthState>();
  private readonly listeners = new Set<(change: DataAuthChange) => void>();
  private readonly builderUserId: () => string | undefined;
  private readonly realm: () => string | undefined;
  readonly expiryPolicy: DataTokenExpiryPolicy;
  private readonly maxRejectedTokens: number;

  constructor(options: DataTokenBrokerOptions = {}) {
    this.builderUserId = options.builderUserId ?? (() => undefined);
    this.realm = options.realm ?? (() => undefined);
    this.expiryPolicy = options.expiryPolicy ?? createDataTokenExpiryPolicy({
      now: options.now,
      skewMs: options.skewMs ?? DATA_TOKEN_SKEW_MS
    });
    this.maxRejectedTokens = options.maxRejectedTokens ?? 8;
  }

  onChange(listener: (change: DataAuthChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(databaseId: string, realm: string | undefined, origin: DataAuthOrigin): void {
    const change = { databaseId, origin, ...(realm ? { realm } : {}) };
    for (const listener of this.listeners) listener(change);
  }

  private findDatabase(databaseId: string, realm: string | undefined): DatabaseAuthState | undefined {
    return this.realms.get(realm ?? '')?.databases.get(databaseId);
  }

  private realmState(key: string): RealmAuthState {
    let state = this.realms.get(key);
    if (!state) {
      state = { generation: Symbol(), databases: new Map() };
      this.realms.set(key, state);
    }
    return state;
  }

  /** Guard async work against a realm switch or teardown, even if the realm is recreated. */
  captureScope(): () => boolean {
    const key = this.realm() ?? '';
    const { generation } = this.realmState(key);
    return () => (this.realm() ?? '') === key && this.realms.get(key)?.generation === generation;
  }

  /** Drop the realm's app, builder and rejected-token state. Defaults to the current realm. */
  clearRealm(realm = this.realm()): void {
    const key = realm ?? '';
    const state = this.realms.get(key);
    if (!state) return;
    this.realms.delete(key);
    for (const databaseId of state.databases.keys()) this.emit(databaseId, realm, 'invalidate');
  }

  private db(databaseId: string, realm: string | undefined): DatabaseAuthState {
    const { databases } = this.realmState(realm ?? '');
    let state = databases.get(databaseId);
    if (!state) {
      state = { account: null, builder: null, rejectedTokens: [] };
      databases.set(databaseId, state);
    }
    return state;
  }

  getActiveAccount(databaseId: string): DataAuthAccount | null {
    return this.findDatabase(databaseId, this.realm())?.account ?? null;
  }

  getActiveToken(databaseId: string): { token: string; userId: string } | null {
    const account = this.getActiveAccount(databaseId);
    if (!account || this.expiryPolicy.isExpired(account.expiresAt)) return null;
    return { token: account.token, userId: account.userId };
  }

  getBuilderAccount(databaseId: string): DataAuthAccount | null {
    return this.findDatabase(databaseId, this.realm())?.builder ?? null;
  }

  getBuilderToken(databaseId: string): { token: string; userId: string } | null {
    const account = this.getBuilderAccount(databaseId);
    if (!account || account.userId !== this.builderUserId()) return null;
    if (this.expiryPolicy.isExpired(account.expiresAt)) return null;
    return { token: account.token, userId: account.userId };
  }

  adoptBuilderToken(databaseId: string, input: AdoptTokenInput): boolean {
    if (!input.userId || !input.token || input.userId !== this.builderUserId()) return false;
    const realm = this.realm();
    const state = this.db(databaseId, realm);
    if (state.rejectedTokens.includes(input.token) || !this.setBuilder(state, input)) return false;
    this.emit(databaseId, realm, input.origin);
    return true;
  }

  private setBuilder(state: DatabaseAuthState, input: AdoptTokenInput): boolean {
    const existing = state.builder;
    const sameUser = existing?.userId === input.userId;
    if (sameUser && existing.token === input.token) return false;
    const authEndpoint = validAuthEndpoint(input.authEndpoint);
    state.builder = {
      userId: input.userId,
      email: input.email || (sameUser ? existing.email : ''),
      token: input.token,
      expiresAt: input.expiresAt,
      rememberMe: input.rememberMe ?? (sameUser ? existing.rememberMe : true),
      ...(authEndpoint ? { authEndpoint } : {})
    };
    return true;
  }

  adoptToken(databaseId: string, input: AdoptTokenInput): boolean {
    if (!input.userId || !input.token) return false;
    const realm = this.realm();
    const state = this.db(databaseId, realm);
    if (state.rejectedTokens.includes(input.token)) return false;
    const existing = state.account;
    const sameUser = existing?.userId === input.userId;
    const sameToken = sameUser && existing.token === input.token;
    const requestOrigin = input.requestOrigin || (sameToken ? existing.requestOrigin : undefined);
    const authEndpoint =
      (sameToken ? existing.authEndpoint : undefined) ?? validAuthEndpoint(input.authEndpoint);
    const unchanged =
      sameToken &&
      existing.requestOrigin === requestOrigin &&
      existing.authEndpoint === authEndpoint;
    state.account = {
      userId: input.userId,
      email: input.email || (sameUser ? existing.email : ''),
      token: input.token,
      expiresAt: input.expiresAt,
      rememberMe: input.rememberMe ?? (sameUser ? existing.rememberMe : true),
      ...(authEndpoint ? { authEndpoint } : {}),
      ...(requestOrigin ? { requestOrigin } : {})
    };
    const builderChanged = input.userId === this.builderUserId() && this.setBuilder(state, input);
    if (unchanged && !builderChanged) return false;
    this.emit(databaseId, realm, input.origin);
    return true;
  }

  setEmail(databaseId: string, userId: string, email: string): void {
    const realm = this.realm();
    const account = this.findDatabase(databaseId, realm)?.account;
    if (!account || account.userId !== userId || !email || account.email === email) return;
    account.email = email;
    this.emit(databaseId, realm, 'email-resolved');
  }

  /** Clear only the matching app session, even when the builder holds the same token. */
  signOut(databaseId: string, expectedToken: string): DataAuthAccount | null {
    const realm = this.realm();
    const state = this.findDatabase(databaseId, realm);
    const account = state?.account;
    if (!account || account.token !== expectedToken) return null;
    this.rejectToken(state, expectedToken);
    state.account = null;
    this.emit(databaseId, realm, 'sign-out');
    return account;
  }

  invalidateToken(databaseId: string, token: string): void {
    if (!token) return;
    const realm = this.realm();
    const state = this.db(databaseId, realm);
    this.rejectToken(state, token);
    let cleared = false;
    if (state.account?.token === token) {
      state.account = null;
      cleared = true;
    }
    if (state.builder?.token === token) {
      state.builder = null;
      cleared = true;
    }
    if (cleared) this.emit(databaseId, realm, 'invalidate');
  }

  /** Drop matching sessions (all when ownerId is null), returning each token only once. */
  endSessions(databaseId: string, ownerId: string | null): DataAuthAccount[] {
    const realm = this.realm();
    const state = this.findDatabase(databaseId, realm);
    if (!state) return [];
    const ended: DataAuthAccount[] = [];
    const end = (account: DataAuthAccount) => {
      this.rejectToken(state, account.token);
      if (!ended.some((other) => other.token === account.token)) ended.push(account);
    };
    const { account, builder } = state;
    const endAccount = account && (ownerId === null || account.userId === ownerId);
    if (builder && (ownerId === null || builder.userId === ownerId)) {
      end(builder);
      state.builder = null;
    }
    if (endAccount) {
      end(account);
      state.account = null;
    }
    if (ended.length > 0) {
      this.emit(databaseId, realm, endAccount ? 'sign-out' : 'invalidate');
    }
    return ended;
  }

  private rejectToken(state: DatabaseAuthState, token: string): void {
    if (state.rejectedTokens.includes(token)) return;
    state.rejectedTokens.push(token);
    if (state.rejectedTokens.length > this.maxRejectedTokens) state.rejectedTokens.shift();
  }

  isInvalidToken(databaseId: string, token: string): boolean {
    return this.findDatabase(databaseId, this.realm())?.rejectedTokens.includes(token) ?? false;
  }

  /** Full snapshots (tokens included) for the host's persisted store. */
  exportState(): BrokerSnapshot[] {
    return this.exportSlot('account');
  }

  exportBuilders(): BrokerSnapshot[] {
    return this.exportSlot('builder');
  }

  private exportSlot(slot: 'account' | 'builder'): BrokerSnapshot[] {
    const snapshots: BrokerSnapshot[] = [];
    for (const [realm, { databases }] of this.realms) {
      for (const [databaseId, state] of databases) {
        const account = state[slot];
        if (account) snapshots.push({ databaseId, ...(realm ? { realm } : {}), account });
      }
    }
    return snapshots;
  }

  restoreState(databaseId: string, account: DataAuthAccount, realm?: string): void {
    this.restoreSlot('account', databaseId, account, realm);
  }

  restoreBuilder(databaseId: string, account: DataAuthAccount, realm?: string): void {
    this.restoreSlot('builder', databaseId, account, realm);
  }

  private restoreSlot(
    slot: 'account' | 'builder',
    databaseId: string,
    account: DataAuthAccount,
    realm: string | undefined
  ): void {
    const state = this.db(databaseId, realm);
    if (state[slot] || state.rejectedTokens.includes(account.token)) return;
    state[slot] = account;
    this.emit(databaseId, realm, 'restore');
  }

  getState(databaseId: string): DataAuthState {
    const realm = this.realm();
    const account = this.findDatabase(databaseId, realm)?.account;
    return {
      databaseId,
      ...(realm ? { realm } : {}),
      account: account ? { userId: account.userId, email: account.email, expiresAt: account.expiresAt } : null
    };
  }
}

export function createDataTokenBroker(options?: DataTokenBrokerOptions): DataTokenBroker {
  return new DataTokenBroker(options);
}

export function toDbToolsDataAuthBroker(
  broker: DataTokenBroker,
  options?: DbToolsBrokerAdapterOptions
): DbToolsDataAuthBroker {
  return {
    expiryPolicy: broker.expiryPolicy,
    captureScope: () => broker.captureScope(),
    getActiveToken(databaseId) {
      const active = broker.getActiveToken(databaseId);
      if (!active) return null;
      const account = broker.getActiveAccount(databaseId);
      if (!account || account.token !== active.token || account.userId !== active.userId) return null;
      const { email, expiresAt, requestOrigin } = account;
      return { ...active, email, expiresAt, ...(requestOrigin ? { origin: requestOrigin } : {}) };
    },
    isInvalidToken(databaseId, token) {
      return broker.isInvalidToken(databaseId, token);
    },
    adoptToken(databaseId, token: ActiveDataToken) {
      if (!token.userId) return;
      const requestOrigin = token.origin === 'harvest' ? undefined : token.origin;
      const isCurrent = broker.captureScope();
      const origin = requestOrigin ?? options?.requestOrigin?.();
      if (!isCurrent()) return;
      broker.adoptToken(databaseId, {
        userId: token.userId,
        token: token.token,
        expiresAt: token.expiresAt,
        ...(token.email ? { email: token.email } : {}),
        requestOrigin: origin,
        origin: options?.origin ?? 'harvest'
      });
    }
  };
}

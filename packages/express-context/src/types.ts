/**
 * Shared types for Constructive Express middleware.
 *
 * These types describe the resolved API structure, RLS module, auth settings,
 * database feature flags, and other config that middleware attaches to the
 * Express request. Extracted from graphql/server so any Express-based service
 * (PostGraphile, LLM sidecar, etc.) can share the same context.
 */

import type { Pool, PoolClient } from 'pg';

import type { BillingClient } from './billing-client';
import type { RequestProtection } from './request-protection';

// ─── API Structure ──────────────────────────────────────────────────────────

export interface DatabaseSettings {
  enableAggregates: boolean;
  enablePostgis: boolean;
  enableSearch: boolean;
  enablePresignedUploads: boolean;
  enableManyToMany: boolean;
  enableConnectionFilter: boolean;
  enableLtree: boolean;
  enableLlm: boolean;
  enableRealtime: boolean;
  enableBulk: boolean;
  enableI18n: boolean;
}

export interface PubkeyChallengeSettings {
  schema: string;
  cryptoNetwork: string;
  signUpWithKey: string;
  signInRequestChallenge: string;
  signInRecordFailure: string;
  signInWithChallenge: string;
}

export interface WebauthnSettings {
  schema: string;
  credentialsSchema: string;
  sessionsSchema: string;
  sessionSecretsSchema: string;
  rpId: string;
  rpName: string;
  originAllowlist: string[];
  attestationType: string;
  requireUserVerification: boolean;
  residentKey: string;
  challengeExpirySeconds: number;
}

export interface RlsModule {
  authenticate: string;
  authenticateStrict: string;
  privateSchema: {
    schemaName: string;
  };
  publicSchema: {
    schemaName: string;
  };
  currentRole: string;
  currentRoleId: string;
  currentIpAddress: string;
  currentUserAgent: string;
}

export interface AuthSettings {
  cookieSecure?: boolean;
  cookieSamesite?: string;
  cookieDomain?: string | null;
  cookieHttponly?: boolean;
  cookieMaxAge?: string | null;
  cookiePath?: string;
  rememberMeDuration?: string | null;
  enableCaptcha?: boolean;
  captchaSiteKey?: string | null;
  /** Schema holding the tenant's server-only auth procedures. */
  privateSchema?: string;
}

/**
 * Where a tenant's auth surface physically lives.
 *
 * Only schemas and relation names — the generated procedure names
 * (`sign_in_identity`, `sign_up_identity`, `verify_idp`, `link_identity`) are
 * fixed by the generators that emit them.
 */
export interface AuthSurface {
  /** Schema holding `sign_in_identity` / `sign_up_identity` / `verify_idp`. */
  privateSchema: string;
  /** Schema holding `link_identity` (an authenticated user action). */
  publicSchema: string;
  /** Schema holding the user-facing identifier views (`emails`, connected accounts). */
  identifiersPublicSchema: string;
  /** Physical name of the emails relation in that schema. */
  emailsTable: string;
  /** Physical name of the connected-accounts relation the owner can read. */
  connectedAccountsView: string;
}

/** One identity provider row, with its client secret resolved. */
export interface IdentityProviderConfig {
  id: string;
  /** The `:provider` path segment. */
  slug: string;
  kind: string;
  displayName: string;
  enabled: boolean;
  clientId: string;
  clientSecret: string | null;
  authorizationUrl: string | null;
  tokenUrl: string | null;
  userinfoUrl: string | null;
  issuerUrl: string | null;
  discoveryUrlOverride: string | null;
  discoveryDoc: Record<string, unknown> | null;
  /** Cached JWKS for id_token verification, refreshed by the callback leg. */
  jwks: Record<string, unknown> | null;
  jwksFetchedAt: Date | null;
  /** Additional audiences accepted in an id_token (native app clients). */
  acceptableClientIds: string[];
  scopes: string[];
  extraAuthorizationParams: Record<string, string>;
  emailOptional: boolean;
  allowLinkByEmail: boolean;
  skipNonceCheck: boolean;
  pkceEnabled: boolean;
}

export interface IdentityProvidersModule {
  /** Keyed by slug. */
  providers: Record<string, IdentityProviderConfig>;
  /** Physical location the providers were read from, for error context. */
  source: { schemaName: string; tableName: string };
}

export interface ApiStructure {
  apiId?: string;
  /** Pool for the database this API is served from. */
  tenantPool: Pool;
  placementGeneration?: string;
  placementDatabase?: string;
  anonRole: string;
  roleName: string;
  schema: string[];
  rlsModule?: RlsModule;
  realtimeModule?: { schemaName: string };
  domains?: string[];
  databaseId?: string;
  isPublic?: boolean;
  authSettings?: AuthSettings;
  corsOrigins?: string[];
  databaseSettings?: DatabaseSettings;
  pubkeyChallengeSettings?: PubkeyChallengeSettings;
  webauthnSettings?: WebauthnSettings;
}

export type ApiError = { errorHtml: string };
export type ApiConfigResult = ApiStructure | ApiError | null;

// ─── Auth Token ─────────────────────────────────────────────────────────────

export type ConstructiveAPIToken = {
  id?: string;
  user_id?: string;
  principal_id?: string;
  session_id?: string;
  access_level?: string;
  kind?: string;
  /** Session lineage: the top of this session's exchange chain. */
  root_session_id?: string;
  /** Session lineage: the session this one was exchanged from, if any. */
  parent_session_id?: string;
  /** Caller-declared purpose recorded on the credential at exchange time. */
  intent?: string;
  [key: string]: unknown;
};

// ─── Billing & Metering Types ───────────────────────────────────────────────

export interface BillingConfig {
  publicSchema: string;
  privateSchema: string;
  recordUsageFunction: string;
  checkBillingQuotaFunction: string;
}

export interface InferenceLogConfig {
  schema: string;
  tableName: string;
}

/** One entity scope's agent conversation tables, and the memberships table of that scope. */
export interface AgentChatScope {
  scope: string;
  /** The column on the thread and message tables that names the entity. */
  entityField: string;
  schemaName: string;
  threadTableName: string | null;
  hasThreadStatus?: boolean;
  messageTableName: string | null;
  taskTableName: string | null;
  membershipsSchemaName: string;
  membershipsTableName: string;
  /** The column on the memberships table that names the entity. */
  membershipsEntityField: string;
}

export interface AgentChatConfig {
  scopes: AgentChatScope[];
}

/** One provisioned function-module scope's compute table names. */
export interface ComputeModuleConfig {
  schemaName: string;
  definitionsTableName: string;
  bindingsTableName: string;
  invocationsSchemaName: string;
  invocationsTableName: string;
  /**
   * Scope-key column of the invocations table, read from the metaschema
   * (`function_invocation_module.entity_field`): `database_id` for the
   * database scope, `NULL` for global scopes (platform/app), or the entity
   * key column for entity scopes. Consumers set this column on invocation
   * inserts instead of switching on scope name.
   */
  invocationsEntityField: string | null;
}

/**
 * All function modules provisioned on the database. A database may have one
 * per scope; every module is exposed and RLS governs access to each.
 */
export interface ComputeConfig {
  modules: ComputeModuleConfig[];
}

/**
 * The tenant's app-scoped events module: where `record_event` and
 * `record_error` live. `recordError` is null on a tenant whose events module
 * predates the function; callers must report that rather than skip silently.
 */
export interface EventsConfig {
  privateSchemaName: string;
  recordEvent: string;
  recordError: string | null;
}

/**
 * The models one database's requests run against, as the database configured
 * them. A null model is not configured there: the caller uses its runtime
 * default. Provider and base URL are the deployment's, never the database's.
 */
export interface LlmConfig {
  embeddingModel: string | null;
  chatModel: string | null;
}

/**
 * Whether a database may be served right now, as read from
 * `metaschema_public.database`. A database the plane does not know is not
 * servable either (`exists: false`).
 */
export interface DatabaseStanding {
  exists: boolean;
  suspended: boolean;
  suspendedAt: Date | null;
  reason: string | null;
}

/** Whether a database is the platform's own (`metaschema_public.database.platform`). */
export interface PlatformDatabase {
  platform: boolean;
}

// ─── Module Types Map ───────────────────────────────────────────────────────

/**
 * Maps built-in loader names to their resolved types.
 *
 * This enables typed access via `useModule`:
 *   const rls = await ctx.useModule('rlsModule'); // typed as RlsModule | undefined
 *
 * Custom loaders (not in this map) return `unknown`.
 */
export interface BuiltinModuleMap {
  rlsModule: RlsModule;
  realtimeModule: { schemaName: string };
  corsOrigins: string[];
  databaseSettings: DatabaseSettings;
  authSettings: AuthSettings;
  authSurface: AuthSurface;
  identityProviders: IdentityProvidersModule;
  pubkeyChallengeSettings: PubkeyChallengeSettings;
  webauthnSettings: WebauthnSettings;
  billing: BillingConfig;
  inferenceLog: InferenceLogConfig;
  agentChat: AgentChatConfig;
  llm: LlmConfig;
  compute: ComputeConfig;
  events: EventsConfig;
  requestProtection: RequestProtection;
  standing: DatabaseStanding;
  platform: PlatformDatabase;
}

// ─── Constructive Context ───────────────────────────────────────────────────

/**
 * Callback for executing queries within a tenant-scoped transaction
 * with proper pgSettings (role, claims, request_id).
 */
export type WithPgClient = <T>(
  fn: (client: PoolClient) => Promise<T>,
) => Promise<T>;

/**
 * The full tenant context attached to `req.constructive` by the middleware.
 * Any Express-based service can use this to interact with the tenant database.
 */
export interface ConstructiveContext {
  /** Resolved API structure (database, schemas, RLS, feature flags) */
  api: ApiStructure;
  /** Authenticated token (null for anonymous requests) */
  token: ConstructiveAPIToken | null;
  /** pgSettings for SET LOCAL in tenant transactions */
  pgSettings: Record<string, string>;
  /** Database UUID from the API resolver */
  databaseId: string | null;
  /** Authenticated user ID from the JWT token */
  userId: string | null;
  /** Per-request correlation ID for distributed tracing */
  requestId: string;
  /** Tenant database connection pool */
  pool: Pool;
  /** Execute a function within a tenant-scoped RLS transaction */
  withPgClient: WithPgClient;

  /**
   * Resolve a per-database module on demand (lazy, cached).
   *
   * Only fires the SQL query on the first call per databaseId per TTL window.
   * Subsequent calls return the cached result instantly.
   *
   * Built-in modules are typed:
   *   const rls = await ctx.useModule('rlsModule');     // RlsModule | undefined
   *   const auth = await ctx.useModule('authSettings');  // AuthSettings | undefined
   *
   * Custom modules return unknown:
   *   const custom = await ctx.useModule('myModule');    // unknown
   *
   * Returns undefined if:
   *   - No loader registry was provided to the middleware
   *   - The named loader isn't registered
   *   - The module isn't provisioned for this database
   */
  useModule: {
    <K extends keyof BuiltinModuleMap>(name: K): Promise<BuiltinModuleMap[K] | undefined>;
    (name: string): Promise<unknown>;
  };

  /**
   * Resolve a shared BillingClient bound to an entity.
   *
   * Defaults to the request token's `entity_id`. Callers that have already
   * verified caller access to a route entity under RLS (e.g.
   * `/v1/orgs/:entity_id/threads/:thread_id/messages`) may pass `entityId`
   * so quota checks and usage recording bind to that entity instead of the
   * token's default entity.
   *
   * Returns a BillingClient with `checkQuota`, `recordUsage`, and
   * `logInference` methods. Returns null if billing_module is not
   * provisioned for this database or if no entity ID is available.
   *
   * Lazy: only resolves billing/inferenceLog loaders on first call.
   * Cached per entityId for the lifetime of the request.
   */
  useBilling(entityId?: string): Promise<BillingClient | null>;

  /**
   * Resolve the models this database's requests run against.
   *
   * Returns the models the database configured, or null when it has none.
   * Callers fall back to their runtime configuration for a null config or a
   * null model.
   *
   * Lazy: only resolves the llm loader on first call.
   * Cached: subsequent calls return the same config instance.
   */
  useLlm(): Promise<LlmConfig | null>;
}

// ─── Express Augmentation ───────────────────────────────────────────────────

declare global {
  namespace Express {
    interface Request {
      api?: ApiStructure;
      clientIp?: string;
      requestId?: string;
      token?: ConstructiveAPIToken;
      constructive?: ConstructiveContext;
    }
  }
}

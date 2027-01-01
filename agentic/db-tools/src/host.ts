/**
 * Host contract for the Constructive database tools.
 *
 * The typed db tools were extracted from Constructive Desktop, where they read
 * an Electron-side `runtime` singleton (account store, backend config, data-auth
 * broker, preview token). Hosts inject that surface per instance with
 * `createDbTools`, or once at startup with `configureHost`.
 *
 * Nothing here is harness-specific: the host is the *application* a tool acts
 * on behalf of, so the same contract serves whichever adapter runs the tools.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

import type { PlanAgent, ToolCallSuggestion } from '@agentic-kit/harness';

import type { DataTokenExpiryPolicy } from './data-token-expiry';
import { failureText, noBackendFailure, type Result, suggest } from './failure';
import { thrownText } from './graphql-http';
import type { HostProjectStore } from './project-store';
import type { ProvisionStage } from './provision-database/request-database';

export type HostAccount = {
  userId: string;
  /** Shown beside the user id in a plan, when the host knows it. */
  email?: string;
  /** The agent of the person the session acts as, when it acts as one; a plan names it beside the account. */
  agent?: PlanAgent;
  accessToken: string;
  apiKey?: string;
  backend?: HostBackendConfig;
};

export type HostBackendConfig = {
  apiEndpoint?: string;
  /** The host-configured platform auth endpoint. */
  authEndpoint?: string;
  modulesEndpoint?: string;
  agentEndpoint?: string;
  computeEndpoint?: string;
};

/**
 * The tools never default to a backend: with no configured endpoint they fail
 * and say so, rather than sending the account credential to a guessed host.
 */
export function noBackendReason(hint?: string): string {
  return failureText(noBackendFailure(hint));
}

export type ActiveDataToken = {
  token: string;
  userId?: string;
  email?: string;
  expiresAt: number;
  origin?: string;
};

/**
 * Optional data-plane token broker: remembers per-database end-user tokens
 * across tool calls and invalidates declined/expired ones. Hosts without a
 * broker fall back to the preview-token harvest on every call.
 */
export interface DataAuthBroker {
  /** The broker's acceptance policy takes precedence over the host's preview fallback. */
  expiryPolicy?: DataTokenExpiryPolicy;
  /** Capture a guard that becomes false when the harvest's credential scope is no longer current. */
  captureScope?(): () => boolean;
  getActiveToken(databaseId: string): ActiveDataToken | undefined | null;
  isInvalidToken(databaseId: string, token: string): boolean;
  adoptToken(databaseId: string, token: ActiveDataToken): void;
}

/** Token harvested from the host's app preview (end-user sign-in). */
export type PreviewToken = {
  accessToken: string;
  accessTokenExpiresAt?: string;
  userId?: string;
  email?: string;
};

/**
 * Overlay layered over the pinned base preset when provisioning a database.
 * Structurally the `ProvisionOverlay` from `provision-database/resolve`; typed
 * loosely here to keep `host.ts` free of provision-internal imports.
 */
export interface HostProvisionOverlay {
  preset?: string;
  add?: (string | [string, Record<string, unknown>])[];
  remove?: string[];
}

/**
 * A minted secret handed to the host for out-of-band delivery (.env write +
 * one-time reveal). The plaintext never enters tool results or the transcript;
 * the harness forgets it after this call.
 */
export type SecretDelivery = {
  databaseId: string;
  /** Project directory whose `.env` receives the key. */
  cwd: string;
  envVar: string;
  plaintext: string;
  keyId: string;
  expiresAt?: string;
};

/**
 * Context for a host-side step-up using the database's published auth endpoint.
 */
export type StepUpRequest = {
  databaseId: string;
  databaseName: string;
  authEndpoint: string;
};

/** The computed-column expressions a backend builds: see `ToolsHost.computedFormulas`. */
export type ComputedFormulas = 'basic' | 'full';

export interface ToolsHost {
  /**
   * Signed-in platform account, or null/undefined when signed out. It may be a promise: a host that mints a
   * short-lived token answers once it has one. A rejection reads as signed out, like a throw.
   */
  account(): HostAccount | null | undefined | Promise<HostAccount | null | undefined>;
  /** Host-configured backend endpoints (env-aware). */
  backendConfig(): HostBackendConfig | null | undefined;
  /** The shared store of project entries. Every binding and endpoint read and write goes through it. */
  projectStore?(): HostProjectStore;
  /** The network a project's database is bound on: the name of the active backend context. */
  endpointNetwork?(): string | null | undefined;
  /** Optional data-plane token broker (see DataAuthBroker). */
  dataAuthBroker?: DataAuthBroker;
  /**
   * Host-specific sign-in instruction, substituted into signed-out failure
   * reasons (e.g. the CLI's "Run `agent login` to sign in."). Absent hosts get
   * the desktop wording.
   */
  signInHint?: string;
  /**
   * The token of a user of the app of `database`, signed in to the app's own auth plane: harvested from the host's
   * app preview, or one the host keeps for that database. Null when no one is signed in to that app.
   */
  previewToken?(database: { databaseId: string; databaseName: string }): Promise<PreviewToken | null>;
  /** Host-specific instruction for signing in to the app, in place of the desktop wording, when a record tool finds no one. */
  appSignInHint?: string;
  /** Host-specific instruction for restoring a missing app endpoint binding, in the host's own commands or tools. */
  endpointMissingHint?: string;
  /**
   * Host-specific instruction for testing the access rules as users of the app, in the host's own commands, for a
   * host that can make such a user. Absent hosts end explain_access with the sentence that these tools cannot.
   */
  testRulesHint?: string;
  /** Treat tokens expiring within this window as already expired. Default 30s. */
  dataTokenSkewMs?: number;
  /** Preview expiry policy when the broker does not supply one; overrides dataTokenSkewMs. */
  dataTokenExpiryPolicy?: DataTokenExpiryPolicy;
  /**
   * How long provision_database waits for a provision ticket to complete.
   * Default 240s, which keeps an agent tool call under a 5-minute tool
   * timeout; a host that calls the tool outside such a timeout (e.g. a
   * pipeline) can wait longer for a cold provision on a loaded backend.
   */
  provisionPollDeadlineMs?: number;
  /**
   * How long a fresh provision waits for every published endpoint of the
   * tenant (app, auth, admin, storage) to answer after provisioning
   * completes. Default 90s.
   */
  dataPlaneDeadlineMs?: number;
  /**
   * Told when provision_database starts to wait for a database, and each time the wait moves to another stage, so
   * the host can show that a slow provision is still going. A CLI prints a line on stderr.
   */
  provisionProgress?(database: string, stage: ProvisionStage): void;
  /**
   * Optional provision overlay: pick a base preset and/or layer module
   * add/remove on top of it. The base module list always comes from the pinned
   * `node-type-registry` preset — this only customizes it. Distributed as data
   * (e.g. materialized from appstash / a pinned git ref), never as code.
   */
  provisionOverlay?():
    | HostProvisionOverlay
    | null
    | undefined
    | Promise<HostProvisionOverlay | null | undefined>;
  /**
   * Complete MFA step-up for the database's app session in the host's own
   * process (password dialog + verifyPassword). The password never passes
   * through the harness or the model. Resolve true when step-up succeeded.
   */
  requestStepUp?(request: StepUpRequest): Promise<boolean>;
  /**
   * Deliver a minted secret to the user (.env write + one-time reveal).
   * Required for create_api_key — without it the tool refuses to mint.
   */
  deliverSecret?(delivery: SecretDelivery): Promise<void>;
  /**
   * What to tell the agent to do about a database that is gone or belongs to
   * another account, in place of the default advice to bind the directory to
   * a new database.
   */
  reprovisionHint?: string;
  /**
   * Whether the agent may replace a binding through replace_database. Default
   * true. A host that replaces databases only after the user approves (calling
   * `provisionDatabase` in replace mode itself) sets false, and the tool then
   * refuses.
   */
  toolReprovision?: boolean;
  /**
   * Whether the tools prepare packages/app: provision_database clones the app
   * template and installs it while the backend provisions, and run_codegen
   * creates or installs the app it generates into. Default true. A host that
   * prepares the app itself, or not at all, sets false: then nothing is cloned
   * or installed, and run_codegen only generates into an app that is there.
   */
  prewarmApp?: boolean;
  /**
   * The computed-column expressions the host's backend builds. `basic`, the default, is fields, constants, symbolic
   * operators, IS and IS DISTINCT FROM, functions, case and casts, which every backend with computed columns takes.
   * `full` adds AND, OR, NOT, IN, BETWEEN, LIKE and ILIKE, lists of expressions, subscripts and a cast of a cast. Set it
   * only once the backend takes them: with `basic` such an expression is refused before anything is sent.
   */
  computedFormulas?: ComputedFormulas;
  /**
   * The ids of the sample rows the host seeded into the project's database, by table name, in seed order (null for
   * a row that did not land). A value "@<table>[<index>]" in add_records, update_records or delete_records names one of them, and delete_records
   * can delete every seeded row of a table that is still there.
   * A host that seeds no rows leaves it out, and such a value then fails.
   */
  seededRows?(cwd: string): Promise<Readonly<Record<string, readonly (string | null)[]>> | null>;
}

export const DEFAULT_DATA_TOKEN_SKEW_MS = 30_000;

const DEFAULT_REPROVISION_ADVICE =
  'Bind the directory to a new database in place of this one: the schema is rebuilt from the project, and records do not carry over.';

/** The advice for a database that is gone or under another account. */
export function reprovisionAdvice(host: ToolsHost): string {
  if (host.reprovisionHint) return host.reprovisionHint;
  if (host.toolReprovision === false) return 'Ask the user to re-provision it from the app.';
  return DEFAULT_REPROVISION_ADVICE;
}

/** The call that binds the directory to a new database in place of its own, when the agent may make it. */
export function replaceCall(host: ToolsHost): { calls?: ToolCallSuggestion[] } {
  return host.toolReprovision === false ? {} : { calls: [suggest('replace_database', {}, 'Bind the directory to a new, empty database in place of this one', ['database_name'])] };
}

let currentHost: ToolsHost | null = null;
const toolHost = new AsyncLocalStorage<ToolsHost>();

export function configureHost(host: ToolsHost): void {
  currentHost = host;
}

export function withToolsHost<T>(host: ToolsHost, work: () => T): T {
  return toolHost.run(host, work);
}

// A host callback may throw (a backend override that is not a URL, a locked
// keychain); a tool returns a failure instead.

/** The host's backend config, or `no-backend` when the host could not give it. */
export function readBackendConfig(host: ToolsHost): Result<HostBackendConfig | null | undefined> {
  try {
    return { kind: 'ok', value: host.backendConfig() };
  } catch (err) {
    return {
      kind: 'failed',
      failure: {
        code: 'no-backend',
        message: `Could not read the backend settings: ${thrownText(err)}`,
        hint: 'Fix the backend settings, then retry.',
      },
    };
  }
}

/** The signed-in account, or `signed-out` when the host could not give it (it threw, or its promise rejected). */
export async function readAccount(host: ToolsHost, backend?: HostBackendConfig | null): Promise<Result<HostAccount | null | undefined>> {
  try {
    const account = await host.account();
    if (account?.backend && (!backend || (Object.keys(account.backend) as Array<keyof HostBackendConfig>)
      .some((plane) => account.backend[plane] !== backend[plane]))) {
      return { kind: 'failed', failure: { code: 'signed-out', message: 'The account and backend no longer match. Retry the command.' } };
    }
    return { kind: 'ok', value: account };
  } catch (err) {
    return {
      kind: 'failed',
      failure: {
        code: 'signed-out',
        message: `Could not read the signed-in account: ${thrownText(err)}`,
        hint: host.signInHint ?? 'Sign in again, then retry.',
      },
    };
  }
}

export function getHost(): ToolsHost {
  const host = toolHost.getStore() ?? currentHost;
  if (!host) {
    throw new Error(
      '@agentic-kit/db-tools host not configured. Call configureHost() or use createDbTools({ host }).'
    );
  }
  return host;
}

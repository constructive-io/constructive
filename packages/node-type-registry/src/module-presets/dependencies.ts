/** Module dependencies and the scope at which each must be satisfied. */

import type { BaseModuleOptions, ModuleEntry } from './types';

/**
 * `same` requires the dependent's scope. `app`, `org`, and `platform` require
 * the named scope. `unscoped` needs only a matching module in the database.
 * `runtime` dependencies cannot be inferred from the preset.
 */
export type DependencyScope =
  | 'same'
  | 'app'
  | 'org'
  | 'platform'
  | 'unscoped'
  | 'runtime';

/**
 * `entity_scope` applies to scopes that name an entity. `group_scope` applies
 * to groups nested under an organization and cannot be inferred from the preset.
 * An option condition applies only when the dependent's option is truthy.
 */
export type DependencyCondition =
  | 'entity_scope'
  | 'group_scope'
  | { option: string };

/** Scopes that name an entity. */
export const entityScopes = ['org', 'user'] as const;

/** One module reading one sibling plane. */
export interface ModuleDependency {
  /** Module that must be installed. */
  module: string;
  /** Where it must be installed, relative to the reader. */
  scope: DependencyScope;
  /** What the reader wants from it, in the reader's own words. */
  reason: string;
  /** Options the auto-added entry carries, beyond `scope`. */
  options?: BaseModuleOptions & Record<string, unknown>;
  /** When the dependency applies; omitted → always. */
  when?: DependencyCondition;
}

/** Prerequisites for each module's supported behavior. */
export const moduleDependencies: Record<string, ModuleDependency[]> = {
  billing_provider_module: [
    {
      module: 'memberships_module',
      scope: 'app',
      reason: 'only actors with app billing permission may access provider keys',
    },
    {
      module: 'internal_secrets_module',
      scope: 'runtime',
      reason: 'the store its provider key reader reads (database scope, else app)',
    },
  ],
  capabilities_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'identifies users who receive capability grants' },
    {
      module: 'memberships_module',
      scope: 'same',
      reason: 'applies capability grants to members in the same scope',
    },
  ],
  connected_accounts_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the account owner' },
  ],
  crypto_addresses_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the address owner' },
  ],
  crypto_auth_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the signer it authenticates' },
    { module: 'user_state_module', scope: 'unscoped', reason: 'the state it flips on sign-in' },
    { module: 'sessions_module', scope: 'unscoped', reason: 'the session it mints' },
    {
      module: 'crypto_addresses_module',
      scope: 'unscoped',
      reason: 'the addresses a signature is checked against',
    },
  ],
  devices_module: [{ module: 'users_module', scope: 'unscoped', reason: 'the device owner' }],
  email_sender_module: [
    {
      module: 'internal_secrets_module',
      scope: 'runtime',
      reason: 'the database-scope credential store read when a platform email module supplies shared transport',
    },
  ],
  emails_module: [{ module: 'users_module', scope: 'unscoped', reason: 'the address owner' }],
  events_module: [{ module: 'users_module', scope: 'unscoped', reason: 'the event actor' }],
  hierarchy_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'identifies who changed the hierarchy' },
    {
      module: 'memberships_module',
      scope: 'same',
      reason: 'limits hierarchy-based access to eligible members',
    },
  ],
  identity_providers_module: [
    { module: 'sessions_module', scope: 'unscoped', reason: 'the session a federated sign-in mints' },
    {
      module: 'internal_secrets_module',
      scope: 'same',
      reason: 'where a provider client secret is stored',
    },
  ],
  infra_config_module: [
    {
      module: 'memberships_module',
      scope: 'same',
      when: 'entity_scope',
      reason: 'restricts entity configuration access to eligible members',
    },
    { module: 'namespace_module', scope: 'same', reason: 'the K8s namespace it deploys into' },
  ],
  infra_secrets_module: [
    {
      module: 'memberships_module',
      scope: 'same',
      when: 'entity_scope',
      reason: 'restricts entity secret access to eligible members',
    },
    { module: 'namespace_module', scope: 'same', reason: 'the K8s namespace it deploys into' },
  ],
  internal_config_module: [
    {
      module: 'memberships_module',
      scope: 'same',
      when: 'entity_scope',
      reason: 'the membership plane its config policies read',
    },
  ],
  internal_secrets_module: [
    {
      module: 'memberships_module',
      scope: 'same',
      when: 'entity_scope',
      reason: 'the membership plane its secret policies read',
    },
  ],
  invites_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the inviting actor' },
    {
      module: 'memberships_module',
      scope: 'same',
      reason: 'grants membership when an invite is accepted',
    },
    { module: 'emails_module', scope: 'unscoped', reason: 'the address an invite is sent to' },
  ],
  limits_module: [{ module: 'users_module', scope: 'unscoped', reason: 'the actor a limit is spent by' }],
  memberships_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the member' },
    {
      module: 'membership_types_module',
      scope: 'unscoped',
      reason: 'the type a membership row carries',
    },
    {
      module: 'capabilities_module',
      scope: 'same',
      reason: 'provides capabilities for membership grants and defaults',
    },
    {
      module: 'memberships_module',
      scope: 'org',
      when: 'group_scope',
      reason: 'ties group membership to its parent organization',
    },
  ],
  notifications_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the notification recipient' },
    {
      module: 'user_settings_module',
      scope: 'unscoped',
      when: { option: 'has_settings_extension' },
      reason: 'the settings table its settings extension reads',
    },
    {
      module: 'internal_secrets_module',
      scope: 'app',
      reason: 'where its delivery credentials are stored',
    },
  ],
  oauth_requests_module: [
    {
      module: 'user_auth_module',
      scope: 'unscoped',
      reason: 'the auth surface link_identity is emitted into and the sessions its step-up reads',
    },
    {
      module: 'connected_accounts_module',
      scope: 'unscoped',
      reason: 'where a redeemed link ticket binds the identity',
    },
  ],
  phone_numbers_module: [{ module: 'users_module', scope: 'unscoped', reason: 'the number owner' }],
  // principal_auth_module does not require principals_module to be listed separately.
  principal_auth_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the human behind a principal' },
    { module: 'sessions_module', scope: 'unscoped', reason: 'the session a principal mints' },
    { module: 'user_auth_module', scope: 'unscoped', reason: 'the auth surface it extends' },
  ],
  principals_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the human behind a principal' },
    { module: 'capabilities_module', scope: 'unscoped', reason: 'defines the capabilities that may be delegated' },
    {
      module: 'memberships_module',
      scope: 'unscoped',
      reason: 'limits a principal to permissions its owner holds',
    },
  ],
  profiles_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the profile subject' },
    {
      module: 'membership_types_module',
      scope: 'unscoped',
      reason: 'the type a profile is scoped by',
    },
    {
      module: 'memberships_module',
      scope: 'same',
      reason: 'restricts profile visibility to eligible members',
    },
  ],
  resource_module: [
    { module: 'namespace_module', scope: 'same', reason: 'the K8s namespace it deploys into' },
  ],
  function_deployment_module: [
    { module: 'namespace_module', scope: 'same', reason: 'the K8s namespace it deploys into' },
  ],
  graph_module: [
    {
      module: 'merkle_store_module',
      scope: 'same',
      reason: 'the store its graph revisions commit into',
      options: {
        prefix: 'function_graph',
        public_schema_name: 'compute_public',
        private_schema_name: 'compute_private',
        api_name: 'compute',
        capability_key: 'manage_graphs',
      },
    },
  ],
  rls_module: [
    { module: 'sessions_module', scope: 'unscoped', reason: 'the session its claims are read from' },
    {
      module: 'memberships_module',
      scope: 'runtime',
      reason: 'supports access policies based on membership',
    },
    {
      module: 'hierarchy_module',
      scope: 'runtime',
      reason: 'supports access policies based on organization hierarchy',
    },
  ],
  session_secrets_module: [
    { module: 'sessions_module', scope: 'unscoped', reason: 'the sessions it signs' },
  ],
  sessions_module: [{ module: 'users_module', scope: 'unscoped', reason: 'the session subject' }],
  user_auth_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the account it authenticates' },
    {
      module: 'memberships_module',
      scope: 'app',
      reason: 'the app membership a new account is granted',
    },
    { module: 'emails_module', scope: 'unscoped', reason: 'the address sign-up verifies' },
    { module: 'user_state_module', scope: 'unscoped', reason: 'the state sign-in flips' },
    {
      module: 'user_credentials_module',
      scope: 'unscoped',
      reason: 'where a password hash is stored',
    },
    { module: 'sessions_module', scope: 'unscoped', reason: 'the session sign-in mints' },
  ],
  user_settings_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the settings owner' },
  ],
  user_settings_security_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the settings owner' },
  ],
  webauthn_auth_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the account it authenticates' },
    {
      module: 'webauthn_credentials_module',
      scope: 'unscoped',
      reason: 'the credentials an assertion is checked against',
    },
    { module: 'sessions_module', scope: 'unscoped', reason: 'the session an assertion mints' },
    { module: 'session_secrets_module', scope: 'unscoped', reason: 'the challenge signing key' },
    {
      module: 'memberships_module',
      scope: 'app',
      reason: 'prevents passkey sign-in for disabled or banned members',
    },
    { module: 'user_auth_module', scope: 'unscoped', reason: 'the auth surface it extends' },
  ],
  webauthn_credentials_module: [
    { module: 'users_module', scope: 'unscoped', reason: 'the credential owner' },
  ],
};

/** Options of a module entry, or `{}` for a bare name. */
function entryOptions(entry: ModuleEntry): BaseModuleOptions & Record<string, unknown> {
  return typeof entry === 'string' ? {} : ((entry[1] ?? {}) as BaseModuleOptions & Record<string, unknown>);
}

/** Name of a module entry. */
export function moduleEntryName(entry: ModuleEntry): string {
  return typeof entry === 'string' ? entry : entry[0];
}

/**
 * Does this dependency apply to this entry? An unmet condition is not a missing
 * dependency — the reader never looks the plane up.
 */
function applies(dependency: ModuleDependency, entry: ModuleEntry): boolean {
  const condition = dependency.when;
  if (condition === undefined) return true;
  if (condition === 'group_scope') return false;
  if (condition === 'entity_scope') {
    const scope = entryOptions(entry).scope as string | undefined;
    return scope !== undefined && (entityScopes as readonly string[]).includes(scope);
  }
  return Boolean(entryOptions(entry)[condition.option]);
}

/**
 * The scope a dependency has to be satisfied at, or `null` when it cannot be
 * closed over statically (`runtime`) — that dependency is a caller decision
 * driven by data, and the database raises a named error if the plane is absent.
 */
function requiredScope(
  dependency: ModuleDependency,
  dependentScope: string | undefined,
): string | undefined | null {
  switch (dependency.scope) {
  case 'runtime':
    return null;
  case 'unscoped':
    return undefined;
  case 'same':
    return dependentScope;
  default:
    return dependency.scope;
  }
}

/** Does `entries` already carry this module at this scope? */
function isSatisfied(
  entries: ModuleEntry[],
  module: string,
  scope: string | undefined,
): boolean {
  return entries.some((entry) => {
    if (moduleEntryName(entry) !== module) return false;
    // An unscoped dependency reads whichever plane exists, so any entry answers it.
    if (scope === undefined) return true;
    return entryOptions(entry).scope === scope;
  });
}

/** A dependency of a specific entry that the module list does not contain. */
export interface MissingModuleDependency {
  /** Module whose trigger or generator reads the missing plane. */
  dependent: string;
  /** Scope the dependent is installed at, when it is a scoped module. */
  dependent_scope?: string;
  /** Module that has to be installed. */
  required_module: string;
  /** Scope it has to be installed at, when the dependency is scoped. */
  required_scope?: string;
  /** What the dependent reads from it. */
  reason: string;
  /** The module list entry that satisfies it — add this verbatim. */
  declare: ModuleEntry;
}

function declarationFor(
  dependency: ModuleDependency,
  scope: string | undefined,
): ModuleEntry {
  const options = { ...(dependency.options ?? {}), ...(scope ? { scope } : {}) };
  if (Object.keys(options).length === 0) return dependency.module;
  return [dependency.module, options] as ModuleEntry;
}

/**
 * Every dependency of `modules` that `modules` does not satisfy, transitively:
 * an added plane is itself a module with dependencies, so the walk runs to a
 * fixpoint over the list as it grows.
 *
 * Nothing here crosses a database — a module list provisions one database, so
 * every dependency is resolved inside it — and nothing crosses a scope except
 * where the reader itself names the other scope (`user_auth_module` reading the
 * app membership plane, a group trigger reading the org one). A `same`-scope
 * dependency is only ever satisfied by a plane in the dependent's own scope,
 * never by one that happens to exist elsewhere.
 */
export function findMissingModuleDependencies(
  modules: ModuleEntry[],
): MissingModuleDependency[] {
  const missing: MissingModuleDependency[] = [];
  // Entries the closure has decided on so far: the caller's list plus what has
  // already been reported missing, so a plane is reported once, not once per reader.
  const known: ModuleEntry[] = [...modules];
  const pending: ModuleEntry[] = [...modules];

  while (pending.length > 0) {
    const entry = pending.shift() as ModuleEntry;
    const name = moduleEntryName(entry);
    const scope = entryOptions(entry).scope as string | undefined;

    for (const dependency of moduleDependencies[name] ?? []) {
      if (!applies(dependency, entry)) continue;
      const required = requiredScope(dependency, scope);
      if (required === null) continue;
      if (dependency.module === name && required === scope) continue;
      if (isSatisfied(known, dependency.module, required)) continue;

      const declare = declarationFor(dependency, required);
      missing.push({
        dependent: name,
        ...(scope ? { dependent_scope: scope } : {}),
        required_module: dependency.module,
        ...(required ? { required_scope: required } : {}),
        reason: dependency.reason,
        declare,
      });
      known.push(declare);
      pending.push(declare);
    }
  }

  return missing;
}

/** The same sentence the database raises, for a list that has not been provisioned yet. */
export function describeMissingModuleDependency(
  missing: MissingModuleDependency,
): string {
  const at = missing.required_scope ? ` at scope '${missing.required_scope}'` : '';
  const from = missing.dependent_scope
    ? `${missing.dependent} (scope '${missing.dependent_scope}')`
    : missing.dependent;
  return (
    `${from} reads ${missing.required_module}${at} (${missing.reason}), ` +
    `which this module list does not install — add ${JSON.stringify(missing.declare)}`
  );
}

/**
 * `modules` plus the dependency closure it is missing.
 *
 * Caller entries are returned untouched and win every conflict: a plane the
 * caller already declared keeps its prefix, storage key, schema names and
 * feature flags, and only genuinely absent planes are appended. Appending
 * rather than inserting is safe because `provision_database_modules` orders the
 * install itself by module group, not by list position.
 */
export function withRequiredModules(modules: ModuleEntry[]): ModuleEntry[] {
  return [
    ...modules,
    ...findMissingModuleDependencies(modules).map((missing) => missing.declare),
  ];
}

/**
 * Throws unless `modules` is dependency-complete, naming every missing plane and
 * the entry that satisfies it. For callers that want the list they wrote to be
 * the list that installs — a preset under test, a fixture — rather than one
 * silently grown by `withRequiredModules`.
 */
export function assertModuleDependencies(modules: ModuleEntry[]): void {
  const missing = findMissingModuleDependencies(modules);
  if (missing.length === 0) return;
  throw new Error(
    `module list is missing ${missing.length} dependenc${missing.length === 1 ? 'y' : 'ies'}:\n` +
      missing.map((m) => `  - ${describeMissingModuleDependency(m)}`).join('\n'),
  );
}

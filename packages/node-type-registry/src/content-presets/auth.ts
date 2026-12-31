import { mantra } from './mantra';
import { sso } from './sso';
import type { RouteBindingsPreset } from './types';

/**
 * Every auth page the platform serves, for `<sites>_ensure_auth_routes`.
 *
 * `mantra` and `sso` are the sets an operator installs by name. This is their
 * union, read by the ensure verb, which keeps only the bindings whose
 * `requires` module the database has: a tenant gets the pages of the auth
 * features it enabled, and re-running the verb restores the ones that are
 * missing. Composed rather than copied, so retuning either set retunes this.
 */
export const auth: RouteBindingsPreset = {
  kind: 'route_bindings',
  slug: 'auth',
  label: 'Auth pages for the enabled auth features',
  description:
    "Every binding of 'mantra' and 'sso'. Read by <sites>_ensure_auth_routes, which installs the bindings whose required auth module the database has and skips paths that already exist, so deleting a broken auth route and re-running it restores exactly what is missing.",
  bindings: [...mantra.bindings, ...sso.bindings],
};

/**
 * `auth` on a host of its own: the same pages plus the site root redirecting to
 * sign-in. What provisioning ensures on a database's locked account site, which
 * has no content for its root to serve.
 */
export const authStandalone: RouteBindingsPreset = {
  kind: 'route_bindings',
  slug: 'auth-standalone',
  label: 'Auth pages for the enabled auth features, on a dedicated host',
  description:
    "Every binding of 'auth', plus the site root redirecting to sign-in. Ensured on a database's locked account site, whose hostname serves nothing but the auth pages.",
  bindings: [
    ...auth.bindings,
    { path: '/', target: 'redirect', to_path: '/login', anonymous: true },
  ],
};

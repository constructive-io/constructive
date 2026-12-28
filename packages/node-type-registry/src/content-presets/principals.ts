import type { PrincipalPreset } from './types';

/**
 * A principal never gains capabilities its owner lacks. A preset with an unknown
 * capability or a lifetime above the tenant's limits is rejected.
 */
export const readOnlyAnalyst: PrincipalPreset = {
  kind: 'principal',
  slug: 'read-only-analyst',
  label: 'Read-only analyst',
  description:
    'Sees what its owner sees and changes nothing: read-only at every scope, no delegation.',
  definition: {
    is_read_only: true,
    use_admin_owner: false,
    bypass_step_up: false,
    scopes: [
      { membership_type: 'app', allowed_mask_capabilities: null },
      { membership_type: 'org', allowed_mask_capabilities: null }
    ],
    entity_policy: 'inherit_owner',
    delegation: { allowed: false, max_depth: 0 },
    credentials: {
      api_key_ttl: '30 days',
      access_token_ttl: '15 minutes',
      refresh_token_ttl: '7 days',
      max_chain_age: '30 days'
    }
  }
};

/** Creating a deploy bot requires fresh MFA unless step-up bypass is disabled. */
export const deployBot: PrincipalPreset = {
  kind: 'principal',
  slug: 'deploy-bot',
  label: 'Deploy bot',
  description:
    'Manages services, sites, and domains for the organizations it is scoped to; nothing else. Unattended: bypasses step-up, may delegate one level. Creating one requires a fresh MFA proof.',
  definition: {
    is_read_only: false,
    use_admin_owner: false,
    bypass_step_up: true,
    scopes: [
      { membership_type: 'app', allowed_mask_capabilities: [] },
      {
        membership_type: 'org',
        allowed_mask_capabilities: ['manage_services', 'manage_sites', 'manage_domains']
      }
    ],
    entity_policy: 'require_list',
    delegation: { allowed: true, max_depth: 1 },
    credentials: {
      api_key_ttl: '30 days',
      access_token_ttl: '15 minutes',
      refresh_token_ttl: '7 days',
      max_chain_age: '30 days'
    }
  }
};

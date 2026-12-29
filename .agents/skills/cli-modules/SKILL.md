---
name: cli-modules
description: CLI tool (csdk) for the modules API — provides CRUD commands for 90 tables and 6 custom operations
---

# cli-modules

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the modules API — provides CRUD commands for 90 tables and 6 custom operations

## Usage

```bash
# Context management
csdk context create <name> --endpoint <url>
csdk context use <name>

# Authentication
csdk auth set-token <token>

# Config variables
csdk config set <key> <value>
csdk config get <key>

# CRUD for any table (e.g. agent-module)
csdk agent-module list
csdk agent-module get --id <value>
csdk agent-module create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty agent-module list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk agent-module list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty agent-module create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [agent-module](references/agent-module.md)
- [api-surface-module](references/api-surface-module.md)
- [app-module](references/app-module.md)
- [billing-module](references/billing-module.md)
- [billing-provider-module](references/billing-provider-module.md)
- [blueprint](references/blueprint.md)
- [blueprint-construction](references/blueprint-construction.md)
- [blueprint-template](references/blueprint-template.md)
- [capabilities-module](references/capabilities-module.md)
- [catalog-module](references/catalog-module.md)
- [cluster-module](references/cluster-module.md)
- [compute-log-module](references/compute-log-module.md)
- [connected-accounts-module](references/connected-accounts-module.md)
- [content-preset-module](references/content-preset-module.md)
- [crypto-addresses-module](references/crypto-addresses-module.md)
- [crypto-auth-module](references/crypto-auth-module.md)
- [data-capabilities-field](references/data-capabilities-field.md)
- [database-provision-module](references/database-provision-module.md)
- [database-settings-module](references/database-settings-module.md)
- [db-pool-config](references/db-pool-config.md)
- [db-pool](references/db-pool.md)
- [db-preset-module](references/db-preset-module.md)
- [db-usage-module](references/db-usage-module.md)
- [default-ids-module](references/default-ids-module.md)
- [denormalized-table-field](references/denormalized-table-field.md)
- [devices-module](references/devices-module.md)
- [domain-module](references/domain-module.md)
- [email-sender-module](references/email-sender-module.md)
- [emails-module](references/emails-module.md)
- [entity-type-provision](references/entity-type-provision.md)
- [events-module](references/events-module.md)
- [file-ref-field](references/file-ref-field.md)
- [function-deployment-module](references/function-deployment-module.md)
- [function-invocation-module](references/function-invocation-module.md)
- [function-module](references/function-module.md)
- [graph-execution-module](references/graph-execution-module.md)
- [graph-module](references/graph-module.md)
- [hierarchy-module](references/hierarchy-module.md)
- [i-18-n-module](references/i-18-n-module.md)
- [identity-providers-module](references/identity-providers-module.md)
- [image-module](references/image-module.md)
- [inference-log-module](references/inference-log-module.md)
- [infra-config-module](references/infra-config-module.md)
- [infra-secrets-module](references/infra-secrets-module.md)
- [integration-providers-module](references/integration-providers-module.md)
- [internal-config-module](references/internal-config-module.md)
- [internal-secrets-module](references/internal-secrets-module.md)
- [invites-module](references/invites-module.md)
- [k-8-s-admission-module](references/k-8-s-admission-module.md)
- [limits-module](references/limits-module.md)
- [machine-module](references/machine-module.md)
- [membership-types-module](references/membership-types-module.md)
- [memberships-module](references/memberships-module.md)
- [merkle-store-module](references/merkle-store-module.md)
- [namespace-module](references/namespace-module.md)
- [notifications-module](references/notifications-module.md)
- [oauth-requests-module](references/oauth-requests-module.md)
- [pages-module](references/pages-module.md)
- [phone-numbers-module](references/phone-numbers-module.md)
- [plans-module](references/plans-module.md)
- [principal-auth-module](references/principal-auth-module.md)
- [principals-module](references/principals-module.md)
- [profiles-module](references/profiles-module.md)
- [rate-limit-meters-module](references/rate-limit-meters-module.md)
- [rate-limits-module](references/rate-limits-module.md)
- [realtime-module](references/realtime-module.md)
- [refusal-log-module](references/refusal-log-module.md)
- [relation-provision](references/relation-provision.md)
- [repository-module](references/repository-module.md)
- [resource-module](references/resource-module.md)
- [rls-module](references/rls-module.md)
- [route-module](references/route-module.md)
- [scope-types-module](references/scope-types-module.md)
- [secure-table-provision](references/secure-table-provision.md)
- [session-secrets-module](references/session-secrets-module.md)
- [sessions-module](references/sessions-module.md)
- [site-surface-module](references/site-surface-module.md)
- [storage-log-module](references/storage-log-module.md)
- [storage-module](references/storage-module.md)
- [table-node-provision](references/table-node-provision.md)
- [transfer-log-module](references/transfer-log-module.md)
- [user-auth-module](references/user-auth-module.md)
- [user-credentials-module](references/user-credentials-module.md)
- [user-settings-module](references/user-settings-module.md)
- [user-settings-security-module](references/user-settings-security-module.md)
- [user-state-module](references/user-state-module.md)
- [users-module](references/users-module.md)
- [webauthn-auth-module](references/webauthn-auth-module.md)
- [webauthn-credentials-module](references/webauthn-credentials-module.md)
- [webhook-module](references/webhook-module.md)
- [embed-text](references/embed-text.md)
- [export-blueprint](references/export-blueprint.md)
- [rag-query](references/rag-query.md)
- [construct-blueprint](references/construct-blueprint.md)
- [copy-template-to-blueprint](references/copy-template-to-blueprint.md)
- [provision-bucket](references/provision-bucket.md)

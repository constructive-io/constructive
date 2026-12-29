---
name: cli-config
description: CLI tool (csdk) for the config API — provides CRUD commands for 9 tables and 23 custom operations
---

# cli-config

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the config API — provides CRUD commands for 9 tables and 23 custom operations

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

# CRUD for any table (e.g. app-internal-secret)
csdk app-internal-secret list
csdk app-internal-secret get --id <value>
csdk app-internal-secret create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty app-internal-secret list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk app-internal-secret list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty app-internal-secret create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [app-internal-secret](references/app-internal-secret.md)
- [config](references/config.md)
- [internal-config](references/internal-config.md)
- [internal-secret](references/internal-secret.md)
- [platform-config](references/platform-config.md)
- [platform-internal-config](references/platform-internal-config.md)
- [platform-internal-secret](references/platform-internal-secret.md)
- [platform-secret](references/platform-secret.md)
- [secret](references/secret.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [internal-secrets-del](references/internal-secrets-del.md)
- [internal-secrets-remove-array](references/internal-secrets-remove-array.md)
- [internal-secrets-rotate](references/internal-secrets-rotate.md)
- [internal-secrets-set](references/internal-secrets-set.md)
- [secrets-del](references/secrets-del.md)
- [secrets-remove-array](references/secrets-remove-array.md)
- [secrets-rotate](references/secrets-rotate.md)
- [secrets-set](references/secrets-set.md)
- [app-internal-secrets-del](references/app-internal-secrets-del.md)
- [app-internal-secrets-remove-array](references/app-internal-secrets-remove-array.md)
- [app-internal-secrets-rotate](references/app-internal-secrets-rotate.md)
- [app-internal-secrets-set](references/app-internal-secrets-set.md)
- [platform-internal-secrets-del](references/platform-internal-secrets-del.md)
- [platform-internal-secrets-remove-array](references/platform-internal-secrets-remove-array.md)
- [platform-internal-secrets-rotate](references/platform-internal-secrets-rotate.md)
- [platform-internal-secrets-set](references/platform-internal-secrets-set.md)
- [platform-secrets-del](references/platform-secrets-del.md)
- [platform-secrets-remove-array](references/platform-secrets-remove-array.md)
- [platform-secrets-rotate](references/platform-secrets-rotate.md)
- [platform-secrets-set](references/platform-secrets-set.md)
- [provision-bucket](references/provision-bucket.md)

---
name: cli-remote
description: CLI tool (csdk) for the remote API — provides CRUD commands for 4 tables and 5 custom operations
---

# cli-remote

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the remote API — provides CRUD commands for 4 tables and 5 custom operations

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

# CRUD for any table (e.g. machine)
csdk machine list
csdk machine get --id <value>
csdk machine create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty machine list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk machine list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty machine create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [machine](references/machine.md)
- [machine-message](references/machine-message.md)
- [machine-project-location](references/machine-project-location.md)
- [machine-session](references/machine-session.md)
- [current-database-id](references/current-database-id.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [machines-enroll](references/machines-enroll.md)
- [provision-bucket](references/provision-bucket.md)

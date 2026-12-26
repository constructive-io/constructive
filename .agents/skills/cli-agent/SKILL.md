---
name: cli-agent
description: CLI tool (csdk) for the agent API — provides CRUD commands for 37 tables and 6 custom operations
---

# cli-agent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the agent API — provides CRUD commands for 37 tables and 6 custom operations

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

# CRUD for any table (e.g. agent)
csdk agent list
csdk agent get --id <value>
csdk agent create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty agent list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk agent list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty agent create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [embedder](references/embedder.md)
- [agent](references/agent.md)
- [agent-event](references/agent-event.md)
- [agent-message](references/agent-message.md)
- [agent-persona](references/agent-persona.md)
- [agent-plan](references/agent-plan.md)
- [agent-prompt](references/agent-prompt.md)
- [agent-resource-chunk](references/agent-resource-chunk.md)
- [agent-resource](references/agent-resource.md)
- [agent-run](references/agent-run.md)
- [agent-run-workspace](references/agent-run-workspace.md)
- [agent-task](references/agent-task.md)
- [agent-thread](references/agent-thread.md)
- [agent-thread-participant](references/agent-thread-participant.md)
- [org-agent](references/org-agent.md)
- [org-agent-event](references/org-agent-event.md)
- [org-agent-message](references/org-agent-message.md)
- [org-agent-persona](references/org-agent-persona.md)
- [org-agent-plan](references/org-agent-plan.md)
- [org-agent-prompt](references/org-agent-prompt.md)
- [org-agent-resource-chunk](references/org-agent-resource-chunk.md)
- [org-agent-resource](references/org-agent-resource.md)
- [org-agent-run](references/org-agent-run.md)
- [org-agent-run-workspace](references/org-agent-run-workspace.md)
- [org-agent-task](references/org-agent-task.md)
- [org-agent-thread](references/org-agent-thread.md)
- [platform-agent](references/platform-agent.md)
- [platform-agent-event](references/platform-agent-event.md)
- [platform-agent-message](references/platform-agent-message.md)
- [platform-agent-persona](references/platform-agent-persona.md)
- [platform-agent-plan](references/platform-agent-plan.md)
- [platform-agent-prompt](references/platform-agent-prompt.md)
- [platform-agent-resource-chunk](references/platform-agent-resource-chunk.md)
- [platform-agent-resource](references/platform-agent-resource.md)
- [platform-agent-run](references/platform-agent-run.md)
- [platform-agent-run-workspace](references/platform-agent-run-workspace.md)
- [platform-agent-task](references/platform-agent-task.md)
- [platform-agent-thread](references/platform-agent-thread.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [agent-event-append](references/agent-event-append.md)
- [org-agent-event-append](references/org-agent-event-append.md)
- [platform-agent-event-append](references/platform-agent-event-append.md)
- [provision-bucket](references/provision-bucket.md)

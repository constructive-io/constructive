---
name: orm-agent
description: ORM client for the agent API — provides typed CRUD operations for 47 tables and 9 custom operations
---

# orm-agent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

ORM client for the agent API — provides typed CRUD operations for 47 tables and 9 custom operations

## Usage

```typescript
// Import the ORM client
import { db } from './orm';

// Available models: agent, agentEvent, agentMessage, agentPersona, agentPersonaResource, agentPlan, agentPrompt, agentResourceChunk, ...
db.<model>.findMany({ select: { id: true } }).execute()
db.<model>.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.<model>.create({ data: { ... }, select: { id: true } }).execute()
db.<model>.update({ where: { id: '<UUID>' }, data: { ... }, select: { id: true } }).execute()
db.<model>.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### Query records

```typescript
const items = await db.agent.findMany({
  select: { id: true }
}).execute();
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [agent](references/agent.md)
- [agent-event](references/agent-event.md)
- [agent-message](references/agent-message.md)
- [agent-persona](references/agent-persona.md)
- [agent-persona-resource](references/agent-persona-resource.md)
- [agent-plan](references/agent-plan.md)
- [agent-prompt](references/agent-prompt.md)
- [agent-resource-chunk](references/agent-resource-chunk.md)
- [agent-resource](references/agent-resource.md)
- [agent-resource-file](references/agent-resource-file.md)
- [agent-resource-repository](references/agent-resource-repository.md)
- [agent-run](references/agent-run.md)
- [agent-run-workspace](references/agent-run-workspace.md)
- [agent-task](references/agent-task.md)
- [agent-thread](references/agent-thread.md)
- [agent-thread-participant](references/agent-thread-participant.md)
- [agent-thread-read](references/agent-thread-read.md)
- [org-agent](references/org-agent.md)
- [org-agent-event](references/org-agent-event.md)
- [org-agent-message](references/org-agent-message.md)
- [org-agent-persona](references/org-agent-persona.md)
- [org-agent-persona-resource](references/org-agent-persona-resource.md)
- [org-agent-plan](references/org-agent-plan.md)
- [org-agent-prompt](references/org-agent-prompt.md)
- [org-agent-resource-chunk](references/org-agent-resource-chunk.md)
- [org-agent-resource](references/org-agent-resource.md)
- [org-agent-run](references/org-agent-run.md)
- [org-agent-run-workspace](references/org-agent-run-workspace.md)
- [org-agent-task](references/org-agent-task.md)
- [org-agent-thread](references/org-agent-thread.md)
- [org-agent-thread-read](references/org-agent-thread-read.md)
- [platform-agent](references/platform-agent.md)
- [platform-agent-event](references/platform-agent-event.md)
- [platform-agent-message](references/platform-agent-message.md)
- [platform-agent-persona](references/platform-agent-persona.md)
- [platform-agent-persona-resource](references/platform-agent-persona-resource.md)
- [platform-agent-plan](references/platform-agent-plan.md)
- [platform-agent-prompt](references/platform-agent-prompt.md)
- [platform-agent-resource-chunk](references/platform-agent-resource-chunk.md)
- [platform-agent-resource](references/platform-agent-resource.md)
- [platform-agent-resource-file](references/platform-agent-resource-file.md)
- [platform-agent-resource-repository](references/platform-agent-resource-repository.md)
- [platform-agent-run](references/platform-agent-run.md)
- [platform-agent-run-workspace](references/platform-agent-run-workspace.md)
- [platform-agent-task](references/platform-agent-task.md)
- [platform-agent-thread](references/platform-agent-thread.md)
- [platform-agent-thread-read](references/platform-agent-thread-read.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [agent-event-append](references/agent-event-append.md)
- [agent-thread-mark-read](references/agent-thread-mark-read.md)
- [org-agent-event-append](references/org-agent-event-append.md)
- [org-agent-thread-mark-read](references/org-agent-thread-mark-read.md)
- [platform-agent-event-append](references/platform-agent-event-append.md)
- [platform-agent-thread-mark-read](references/platform-agent-thread-mark-read.md)
- [provision-bucket](references/provision-bucket.md)

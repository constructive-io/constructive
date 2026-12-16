---
name: orm-agent
description: ORM client for the agent API — provides typed CRUD operations for 26 tables and 1 custom operations
---

# orm-agent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM client for the agent API — provides typed CRUD operations for 26 tables and 1 custom operations

## Usage

```typescript
// Import the ORM client
import { db } from './orm';

// Available models: agent, agentEvent, agentMessage, agentPersona, agentPlan, agentProject, agentPrompt, agentResourceChunk, ...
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
- [agent-plan](references/agent-plan.md)
- [agent-project](references/agent-project.md)
- [agent-prompt](references/agent-prompt.md)
- [agent-resource-chunk](references/agent-resource-chunk.md)
- [agent-resource](references/agent-resource.md)
- [agent-run](references/agent-run.md)
- [agent-run-workspace](references/agent-run-workspace.md)
- [agent-task](references/agent-task.md)
- [agent-thread](references/agent-thread.md)
- [platform-agent](references/platform-agent.md)
- [platform-agent-event](references/platform-agent-event.md)
- [platform-agent-message](references/platform-agent-message.md)
- [platform-agent-persona](references/platform-agent-persona.md)
- [platform-agent-plan](references/platform-agent-plan.md)
- [platform-agent-project](references/platform-agent-project.md)
- [platform-agent-prompt](references/platform-agent-prompt.md)
- [platform-agent-resource-chunk](references/platform-agent-resource-chunk.md)
- [platform-agent-resource](references/platform-agent-resource.md)
- [platform-agent-run](references/platform-agent-run.md)
- [platform-agent-run-workspace](references/platform-agent-run-workspace.md)
- [platform-agent-task](references/platform-agent-task.md)
- [platform-agent-thread](references/platform-agent-thread.md)
- [provision-bucket](references/provision-bucket.md)

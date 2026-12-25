# agentMessage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Message within an agent thread with TextPart/ToolPart jsonb parts

## Usage

```typescript
useAgentMessagesQuery({ selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } } })
useAgentMessageQuery({ id: '<UUID>', selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } } })
useCreateAgentMessageMutation({ selection: { fields: { id: true } } })
useUpdateAgentMessageMutation({ selection: { fields: { id: true } } })
useDeleteAgentMessageMutation({})
```

## Examples

### List all agentMessages

```typescript
const { data, isLoading } = useAgentMessagesQuery({
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});
```

### Create a agentMessage

```typescript
const { mutate } = useCreateAgentMessageMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', databaseId: '<UUID>', deliveredRunId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' });
```

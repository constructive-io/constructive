# orgAgentMessage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Message within an agent thread with TextPart/ToolPart jsonb parts

## Usage

```typescript
useOrgAgentMessagesQuery({ selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } } })
useOrgAgentMessageQuery({ id: '<UUID>', selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentMessageMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentMessageMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentMessageMutation({})
```

## Examples

### List all orgAgentMessages

```typescript
const { data, isLoading } = useOrgAgentMessagesQuery({
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentMessage

```typescript
const { mutate } = useCreateOrgAgentMessageMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', entityId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' });
```

# orgAgentPrompt

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Shared system prompt templates for agent conversations

## Usage

```typescript
useOrgAgentPromptsQuery({ selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useOrgAgentPromptQuery({ id: '<UUID>', selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateOrgAgentPromptMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentPromptMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentPromptMutation({})
```

## Examples

### List all orgAgentPrompts

```typescript
const { data, isLoading } = useOrgAgentPromptsQuery({
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a orgAgentPrompt

```typescript
const { mutate } = useCreateOrgAgentPromptMutation({
  selection: { fields: { id: true } },
});
mutate({ content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

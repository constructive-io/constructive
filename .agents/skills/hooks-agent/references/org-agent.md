# orgAgent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Agent instance registry (human-managed or ephemeral sub-agents)

## Usage

```typescript
useOrgAgentsQuery({ selection: { fields: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } } })
useOrgAgentQuery({ id: '<UUID>', selection: { fields: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } } })
useCreateOrgAgentMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentMutation({})
```

## Examples

### List all orgAgents

```typescript
const { data, isLoading } = useOrgAgentsQuery({
  selection: { fields: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});
```

### Create a orgAgent

```typescript
const { mutate } = useCreateOrgAgentMutation({
  selection: { fields: { id: true } },
});
mutate({ config: '<JSON>', entityId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' });
```

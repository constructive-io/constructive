# agentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Resources (skills, knowledge, conventions) attached to an agent persona

## Usage

```typescript
useAgentPersonaResourcesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useAgentPersonaResourceQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateAgentPersonaResourceMutation({ selection: { fields: { id: true } } })
useUpdateAgentPersonaResourceMutation({ selection: { fields: { id: true } } })
useDeleteAgentPersonaResourceMutation({})
```

## Examples

### List all agentPersonaResources

```typescript
const { data, isLoading } = useAgentPersonaResourcesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a agentPersonaResource

```typescript
const { mutate } = useCreateAgentPersonaResourceMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

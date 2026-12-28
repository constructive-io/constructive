# orgAgentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Resources (skills, knowledge, conventions) attached to an agent persona

## Usage

```typescript
useOrgAgentPersonaResourcesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useOrgAgentPersonaResourceQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateOrgAgentPersonaResourceMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentPersonaResourceMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentPersonaResourceMutation({})
```

## Examples

### List all orgAgentPersonaResources

```typescript
const { data, isLoading } = useOrgAgentPersonaResourcesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a orgAgentPersonaResource

```typescript
const { mutate } = useCreateOrgAgentPersonaResourceMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', entityId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

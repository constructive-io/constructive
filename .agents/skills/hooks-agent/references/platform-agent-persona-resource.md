# platformAgentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Resources (skills, knowledge, conventions) attached to an agent persona

## Usage

```typescript
usePlatformAgentPersonaResourcesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
usePlatformAgentPersonaResourceQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreatePlatformAgentPersonaResourceMutation({ selection: { fields: { id: true } } })
useUpdatePlatformAgentPersonaResourceMutation({ selection: { fields: { id: true } } })
useDeletePlatformAgentPersonaResourceMutation({})
```

## Examples

### List all platformAgentPersonaResources

```typescript
const { data, isLoading } = usePlatformAgentPersonaResourcesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a platformAgentPersonaResource

```typescript
const { mutate } = useCreatePlatformAgentPersonaResourceMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

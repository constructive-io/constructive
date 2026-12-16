# platformAgentProject

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

A named project that agent threads are filed under

## Usage

```typescript
usePlatformAgentProjectsQuery({ selection: { fields: { createdAt: true, id: true, name: true, ownerId: true, updatedAt: true, visibility: true } } })
usePlatformAgentProjectQuery({ id: '<UUID>', selection: { fields: { createdAt: true, id: true, name: true, ownerId: true, updatedAt: true, visibility: true } } })
useCreatePlatformAgentProjectMutation({ selection: { fields: { id: true } } })
useUpdatePlatformAgentProjectMutation({ selection: { fields: { id: true } } })
useDeletePlatformAgentProjectMutation({})
```

## Examples

### List all platformAgentProjects

```typescript
const { data, isLoading } = usePlatformAgentProjectsQuery({
  selection: { fields: { createdAt: true, id: true, name: true, ownerId: true, updatedAt: true, visibility: true } },
});
```

### Create a platformAgentProject

```typescript
const { mutate } = useCreatePlatformAgentProjectMutation({
  selection: { fields: { id: true } },
});
mutate({ name: '<String>', ownerId: '<UUID>', visibility: '<String>' });
```

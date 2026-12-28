# platformAgentResourceRepository

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Attaches an agent resource to a repository it applies to

## Usage

```typescript
usePlatformAgentResourceRepositoriesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
usePlatformAgentResourceRepositoryQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreatePlatformAgentResourceRepositoryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformAgentResourceRepositoryMutation({ selection: { fields: { id: true } } })
useDeletePlatformAgentResourceRepositoryMutation({})
```

## Examples

### List all platformAgentResourceRepositories

```typescript
const { data, isLoading } = usePlatformAgentResourceRepositoriesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a platformAgentResourceRepository

```typescript
const { mutate } = useCreatePlatformAgentResourceRepositoryMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

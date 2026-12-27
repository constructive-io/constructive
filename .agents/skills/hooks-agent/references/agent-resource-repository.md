# agentResourceRepository

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Attaches an agent resource to a repository it applies to

## Usage

```typescript
useAgentResourceRepositoriesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useAgentResourceRepositoryQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateAgentResourceRepositoryMutation({ selection: { fields: { id: true } } })
useUpdateAgentResourceRepositoryMutation({ selection: { fields: { id: true } } })
useDeleteAgentResourceRepositoryMutation({})
```

## Examples

### List all agentResourceRepositories

```typescript
const { data, isLoading } = useAgentResourceRepositoriesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a agentResourceRepository

```typescript
const { mutate } = useCreateAgentResourceRepositoryMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

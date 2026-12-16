# agentProject

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

A named project that agent threads are filed under

## Usage

```typescript
useAgentProjectsQuery({ selection: { fields: { createdAt: true, databaseId: true, id: true, name: true, ownerId: true, primaryDatabaseId: true, updatedAt: true, visibility: true } } })
useAgentProjectQuery({ id: '<UUID>', selection: { fields: { createdAt: true, databaseId: true, id: true, name: true, ownerId: true, primaryDatabaseId: true, updatedAt: true, visibility: true } } })
useCreateAgentProjectMutation({ selection: { fields: { id: true } } })
useUpdateAgentProjectMutation({ selection: { fields: { id: true } } })
useDeleteAgentProjectMutation({})
```

## Examples

### List all agentProjects

```typescript
const { data, isLoading } = useAgentProjectsQuery({
  selection: { fields: { createdAt: true, databaseId: true, id: true, name: true, ownerId: true, primaryDatabaseId: true, updatedAt: true, visibility: true } },
});
```

### Create a agentProject

```typescript
const { mutate } = useCreateAgentProjectMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', name: '<String>', ownerId: '<UUID>', primaryDatabaseId: '<UUID>', visibility: '<String>' });
```

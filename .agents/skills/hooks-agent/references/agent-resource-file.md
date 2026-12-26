# agentResourceFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Bundled files (references, scripts, assets) belonging to an agent resource

## Usage

```typescript
useAgentResourceFilesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useAgentResourceFileQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateAgentResourceFileMutation({ selection: { fields: { id: true } } })
useUpdateAgentResourceFileMutation({ selection: { fields: { id: true } } })
useDeleteAgentResourceFileMutation({})
```

## Examples

### List all agentResourceFiles

```typescript
const { data, isLoading } = useAgentResourceFilesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a agentResourceFile

```typescript
const { mutate } = useCreateAgentResourceFileMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

# platformAgentResourceFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Bundled files (references, scripts, assets) belonging to an agent resource

## Usage

```typescript
usePlatformAgentResourceFilesQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
usePlatformAgentResourceFileQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreatePlatformAgentResourceFileMutation({ selection: { fields: { id: true } } })
useUpdatePlatformAgentResourceFileMutation({ selection: { fields: { id: true } } })
useDeletePlatformAgentResourceFileMutation({})
```

## Examples

### List all platformAgentResourceFiles

```typescript
const { data, isLoading } = usePlatformAgentResourceFilesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a platformAgentResourceFile

```typescript
const { mutate } = useCreatePlatformAgentResourceFileMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

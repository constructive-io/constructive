# orgFilesRename

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for orgFilesRename

## Usage

```typescript
const { mutate } = useOrgFilesRenameMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { fileId: '<UUID>', newFilename: '<String>' } });
```

## Examples

### Use useOrgFilesRenameMutation

```typescript
const { mutate, isPending } = useOrgFilesRenameMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { fileId: '<UUID>', newFilename: '<String>' } });
```

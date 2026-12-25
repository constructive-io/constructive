# platformFilesRename

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformFilesRename

## Usage

```typescript
const { mutate } = usePlatformFilesRenameMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { fileId: '<UUID>', newFilename: '<String>' } });
```

## Examples

### Use usePlatformFilesRenameMutation

```typescript
const { mutate, isPending } = usePlatformFilesRenameMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { fileId: '<UUID>', newFilename: '<String>' } });
```

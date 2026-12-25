# filesRename

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for filesRename

## Usage

```typescript
const { mutate } = useFilesRenameMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { fileId: '<UUID>', newFilename: '<String>' } });
```

## Examples

### Use useFilesRenameMutation

```typescript
const { mutate, isPending } = useFilesRenameMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { fileId: '<UUID>', newFilename: '<String>' } });
```

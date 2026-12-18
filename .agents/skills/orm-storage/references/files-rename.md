# filesRename

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the filesRename mutation

## Usage

```typescript
db.mutation.filesRename({ input: { fileId: '<UUID>', newFilename: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run filesRename

```typescript
const result = await db.mutation.filesRename({ input: { fileId: '<UUID>', newFilename: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

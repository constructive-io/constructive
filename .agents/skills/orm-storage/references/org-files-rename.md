# orgFilesRename

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the orgFilesRename mutation

## Usage

```typescript
db.mutation.orgFilesRename({ input: { fileId: '<UUID>', newFilename: '<String>' } }).execute()
```

## Examples

### Run orgFilesRename

```typescript
const result = await db.mutation.orgFilesRename({ input: { fileId: '<UUID>', newFilename: '<String>' } }).execute();
```

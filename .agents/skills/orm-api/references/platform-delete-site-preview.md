# platformDeleteSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformDeleteSitePreview mutation

## Usage

```typescript
db.mutation.platformDeleteSitePreview({ input: { targetName: '<String>', targetSiteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformDeleteSitePreview

```typescript
const result = await db.mutation.platformDeleteSitePreview({ input: { targetName: '<String>', targetSiteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```

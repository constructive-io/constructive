# deleteSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the deleteSitePreview mutation

## Usage

```typescript
db.mutation.deleteSitePreview({ input: { targetName: '<String>', targetSiteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run deleteSitePreview

```typescript
const result = await db.mutation.deleteSitePreview({ input: { targetName: '<String>', targetSiteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```

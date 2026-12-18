# platformProvisionSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformProvisionSitePreview mutation

## Usage

```typescript
db.mutation.platformProvisionSitePreview({ input: { apex: '<String>', commitId: '<UUID>', name: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformProvisionSitePreview

```typescript
const result = await db.mutation.platformProvisionSitePreview({ input: { apex: '<String>', commitId: '<UUID>', name: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```

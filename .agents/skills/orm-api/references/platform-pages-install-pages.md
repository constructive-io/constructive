# platformPagesInstallPages

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformPagesInstallPages mutation

## Usage

```typescript
db.mutation.platformPagesInstallPages({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformPagesInstallPages

```typescript
const result = await db.mutation.platformPagesInstallPages({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

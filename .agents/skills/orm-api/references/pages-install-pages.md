# pagesInstallPages

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the pagesInstallPages mutation

## Usage

```typescript
db.mutation.pagesInstallPages({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run pagesInstallPages

```typescript
const result = await db.mutation.pagesInstallPages({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

# sitesInstallMantra

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the sitesInstallMantra mutation

## Usage

```typescript
db.mutation.sitesInstallMantra({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run sitesInstallMantra

```typescript
const result = await db.mutation.sitesInstallMantra({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```

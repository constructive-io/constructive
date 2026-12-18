# platformSitesInstallMantra

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformSitesInstallMantra mutation

## Usage

```typescript
db.mutation.platformSitesInstallMantra({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformSitesInstallMantra

```typescript
const result = await db.mutation.platformSitesInstallMantra({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```

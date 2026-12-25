# platformSitesInstallMantra

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSitesInstallMantra

## Usage

```typescript
const { mutate } = usePlatformSitesInstallMantraMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePlatformSitesInstallMantraMutation

```typescript
const { mutate, isPending } = usePlatformSitesInstallMantraMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

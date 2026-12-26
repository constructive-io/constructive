# sitesInstallMantra

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sitesInstallMantra

## Usage

```typescript
const { mutate } = useSitesInstallMantraMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use useSitesInstallMantraMutation

```typescript
const { mutate, isPending } = useSitesInstallMantraMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

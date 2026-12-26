# platformSitesEnsureAuthRoutes

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSitesEnsureAuthRoutes

## Usage

```typescript
const { mutate } = usePlatformSitesEnsureAuthRoutesMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePlatformSitesEnsureAuthRoutesMutation

```typescript
const { mutate, isPending } = usePlatformSitesEnsureAuthRoutesMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

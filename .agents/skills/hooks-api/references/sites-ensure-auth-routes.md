# sitesEnsureAuthRoutes

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sitesEnsureAuthRoutes

## Usage

```typescript
const { mutate } = useSitesEnsureAuthRoutesMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use useSitesEnsureAuthRoutesMutation

```typescript
const { mutate, isPending } = useSitesEnsureAuthRoutesMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', routePreset: '<String>', siteId: '<UUID>' } });
```

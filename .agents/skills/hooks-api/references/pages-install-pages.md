# pagesInstallPages

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for pagesInstallPages

## Usage

```typescript
const { mutate } = usePagesInstallPagesMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePagesInstallPagesMutation

```typescript
const { mutate, isPending } = usePagesInstallPagesMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } });
```

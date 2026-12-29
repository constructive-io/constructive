# platformPagesInstallPages

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformPagesInstallPages

## Usage

```typescript
const { mutate } = usePlatformPagesInstallPagesMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePlatformPagesInstallPagesMutation

```typescript
const { mutate, isPending } = usePlatformPagesInstallPagesMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', pagesPreset: '<String>', siteId: '<UUID>' } });
```

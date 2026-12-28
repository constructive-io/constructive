# platformResourceInstallationsInstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformResourceInstallationsInstall

## Usage

```typescript
const { mutate } = usePlatformResourceInstallationsInstallMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } });
```

## Examples

### Use usePlatformResourceInstallationsInstallMutation

```typescript
const { mutate, isPending } = usePlatformResourceInstallationsInstallMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } });
```

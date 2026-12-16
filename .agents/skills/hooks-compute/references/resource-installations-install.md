# resourceInstallationsInstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for resourceInstallationsInstall

## Usage

```typescript
const { mutate } = useResourceInstallationsInstallMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } });
```

## Examples

### Use useResourceInstallationsInstallMutation

```typescript
const { mutate, isPending } = useResourceInstallationsInstallMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } });
```

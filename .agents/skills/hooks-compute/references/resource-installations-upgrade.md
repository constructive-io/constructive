# resourceInstallationsUpgrade

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for resourceInstallationsUpgrade

## Usage

```typescript
const { mutate } = useResourceInstallationsUpgradeMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } });
```

## Examples

### Use useResourceInstallationsUpgradeMutation

```typescript
const { mutate, isPending } = useResourceInstallationsUpgradeMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } });
```

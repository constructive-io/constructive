# platformResourceInstallationsUpgrade

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformResourceInstallationsUpgrade

## Usage

```typescript
const { mutate } = usePlatformResourceInstallationsUpgradeMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } });
```

## Examples

### Use usePlatformResourceInstallationsUpgradeMutation

```typescript
const { mutate, isPending } = usePlatformResourceInstallationsUpgradeMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } });
```

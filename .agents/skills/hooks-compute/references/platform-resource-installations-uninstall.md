# platformResourceInstallationsUninstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformResourceInstallationsUninstall

## Usage

```typescript
const { mutate } = usePlatformResourceInstallationsUninstallMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { targetInstallationId: '<UUID>' } });
```

## Examples

### Use usePlatformResourceInstallationsUninstallMutation

```typescript
const { mutate, isPending } = usePlatformResourceInstallationsUninstallMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { targetInstallationId: '<UUID>' } });
```

# resourceInstallationsUninstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for resourceInstallationsUninstall

## Usage

```typescript
const { mutate } = useResourceInstallationsUninstallMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { targetInstallationId: '<UUID>' } });
```

## Examples

### Use useResourceInstallationsUninstallMutation

```typescript
const { mutate, isPending } = useResourceInstallationsUninstallMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { targetInstallationId: '<UUID>' } });
```

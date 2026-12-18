# platformResourceInstallationsRollback

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformResourceInstallationsRollback

## Usage

```typescript
const { mutate } = usePlatformResourceInstallationsRollbackMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { commitId: '<UUID>', targetInstallationId: '<UUID>' } });
```

## Examples

### Use usePlatformResourceInstallationsRollbackMutation

```typescript
const { mutate, isPending } = usePlatformResourceInstallationsRollbackMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { commitId: '<UUID>', targetInstallationId: '<UUID>' } });
```

# resourceInstallationsRollback

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for resourceInstallationsRollback

## Usage

```typescript
const { mutate } = useResourceInstallationsRollbackMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { commitId: '<UUID>', targetInstallationId: '<UUID>' } });
```

## Examples

### Use useResourceInstallationsRollbackMutation

```typescript
const { mutate, isPending } = useResourceInstallationsRollbackMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { commitId: '<UUID>', targetInstallationId: '<UUID>' } });
```

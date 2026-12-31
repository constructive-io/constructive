# confirmDeleteAccount

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for confirmDeleteAccount

## Usage

```typescript
const { mutate } = useConfirmDeleteAccountMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { token: '<String>', userId: '<UUID>' } });
```

## Examples

### Use useConfirmDeleteAccountMutation

```typescript
const { mutate, isPending } = useConfirmDeleteAccountMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { token: '<String>', userId: '<UUID>' } });
```

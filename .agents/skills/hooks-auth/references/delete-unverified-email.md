# deleteUnverifiedEmail

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for deleteUnverifiedEmail

## Usage

```typescript
const { mutate } = useDeleteUnverifiedEmailMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { emailId: '<UUID>' } });
```

## Examples

### Use useDeleteUnverifiedEmailMutation

```typescript
const { mutate, isPending } = useDeleteUnverifiedEmailMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { emailId: '<UUID>' } });
```

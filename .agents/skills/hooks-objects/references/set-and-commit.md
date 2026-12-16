# setAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setAndCommit

## Usage

```typescript
const { mutate } = useSetAndCommitMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: '<SetAndCommitInput>' });
```

## Examples

### Use useSetAndCommitMutation

```typescript
const { mutate, isPending } = useSetAndCommitMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: '<SetAndCommitInput>' });
```

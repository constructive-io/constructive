# agentThreadMarkRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for agentThreadMarkRead

## Usage

```typescript
const { mutate } = useAgentThreadMarkReadMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } });
```

## Examples

### Use useAgentThreadMarkReadMutation

```typescript
const { mutate, isPending } = useAgentThreadMarkReadMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } });
```

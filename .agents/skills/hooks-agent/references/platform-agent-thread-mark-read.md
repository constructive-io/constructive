# platformAgentThreadMarkRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformAgentThreadMarkRead

## Usage

```typescript
const { mutate } = usePlatformAgentThreadMarkReadMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } });
```

## Examples

### Use usePlatformAgentThreadMarkReadMutation

```typescript
const { mutate, isPending } = usePlatformAgentThreadMarkReadMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } });
```

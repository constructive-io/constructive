# agentEventAppend

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for agentEventAppend

## Usage

```typescript
const { mutate } = useAgentEventAppendMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { events: '<JSON>', targetRunId: '<UUID>' } });
```

## Examples

### Use useAgentEventAppendMutation

```typescript
const { mutate, isPending } = useAgentEventAppendMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { events: '<JSON>', targetRunId: '<UUID>' } });
```

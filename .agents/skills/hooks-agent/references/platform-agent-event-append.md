# platformAgentEventAppend

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformAgentEventAppend

## Usage

```typescript
const { mutate } = usePlatformAgentEventAppendMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { events: '<JSON>', targetRunId: '<UUID>' } });
```

## Examples

### Use usePlatformAgentEventAppendMutation

```typescript
const { mutate, isPending } = usePlatformAgentEventAppendMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { events: '<JSON>', targetRunId: '<UUID>' } });
```

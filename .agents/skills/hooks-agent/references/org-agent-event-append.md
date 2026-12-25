# orgAgentEventAppend

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for orgAgentEventAppend

## Usage

```typescript
const { mutate } = useOrgAgentEventAppendMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { events: '<JSON>', targetRunId: '<UUID>' } });
```

## Examples

### Use useOrgAgentEventAppendMutation

```typescript
const { mutate, isPending } = useOrgAgentEventAppendMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { events: '<JSON>', targetRunId: '<UUID>' } });
```

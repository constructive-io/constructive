# orgAgentThreadMarkRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for orgAgentThreadMarkRead

## Usage

```typescript
const { mutate } = useOrgAgentThreadMarkReadMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } });
```

## Examples

### Use useOrgAgentThreadMarkReadMutation

```typescript
const { mutate, isPending } = useOrgAgentThreadMarkReadMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } });
```

# agentEventAppend

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the agentEventAppend mutation

## Usage

```typescript
db.mutation.agentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute()
```

## Examples

### Run agentEventAppend

```typescript
const result = await db.mutation.agentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute();
```

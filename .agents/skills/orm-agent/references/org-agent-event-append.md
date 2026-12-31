# orgAgentEventAppend

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the orgAgentEventAppend mutation

## Usage

```typescript
db.mutation.orgAgentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute()
```

## Examples

### Run orgAgentEventAppend

```typescript
const result = await db.mutation.orgAgentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute();
```

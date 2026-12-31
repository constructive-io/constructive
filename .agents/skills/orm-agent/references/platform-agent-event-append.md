# platformAgentEventAppend

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformAgentEventAppend mutation

## Usage

```typescript
db.mutation.platformAgentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute()
```

## Examples

### Run platformAgentEventAppend

```typescript
const result = await db.mutation.platformAgentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute();
```

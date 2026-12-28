# platformAgentThreadMarkRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformAgentThreadMarkRead mutation

## Usage

```typescript
db.mutation.platformAgentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute()
```

## Examples

### Run platformAgentThreadMarkRead

```typescript
const result = await db.mutation.platformAgentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute();
```

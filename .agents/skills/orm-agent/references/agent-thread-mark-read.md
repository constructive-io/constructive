# agentThreadMarkRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the agentThreadMarkRead mutation

## Usage

```typescript
db.mutation.agentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute()
```

## Examples

### Run agentThreadMarkRead

```typescript
const result = await db.mutation.agentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute();
```

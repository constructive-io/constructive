# orgAgentThreadMarkRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the orgAgentThreadMarkRead mutation

## Usage

```typescript
db.mutation.orgAgentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute()
```

## Examples

### Run orgAgentThreadMarkRead

```typescript
const result = await db.mutation.orgAgentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute();
```

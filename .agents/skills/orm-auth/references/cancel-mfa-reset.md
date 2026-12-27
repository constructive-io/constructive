# cancelMfaReset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the cancelMfaReset mutation

## Usage

```typescript
db.mutation.cancelMfaReset({ input: { targetUserId: '<UUID>' } }).execute()
```

## Examples

### Run cancelMfaReset

```typescript
const result = await db.mutation.cancelMfaReset({ input: { targetUserId: '<UUID>' } }).execute();
```

# requestMfaReset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the requestMfaReset mutation

## Usage

```typescript
db.mutation.requestMfaReset({ input: { targetUserId: '<UUID>' } }).execute()
```

## Examples

### Run requestMfaReset

```typescript
const result = await db.mutation.requestMfaReset({ input: { targetUserId: '<UUID>' } }).execute();
```

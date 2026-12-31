# reviewMfaRecoveryRequest

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the reviewMfaRecoveryRequest mutation

## Usage

```typescript
db.mutation.reviewMfaRecoveryRequest({ input: { action: '<String>', note: '<String>', recoveryRequestId: '<UUID>' } }).execute()
```

## Examples

### Run reviewMfaRecoveryRequest

```typescript
const result = await db.mutation.reviewMfaRecoveryRequest({ input: { action: '<String>', note: '<String>', recoveryRequestId: '<UUID>' } }).execute();
```

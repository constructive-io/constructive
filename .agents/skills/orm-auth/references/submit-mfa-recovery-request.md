# submitMfaRecoveryRequest

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the submitMfaRecoveryRequest mutation

## Usage

```typescript
db.mutation.submitMfaRecoveryRequest({ input: { mfaChallengeToken: '<String>' } }).execute()
```

## Examples

### Run submitMfaRecoveryRequest

```typescript
const result = await db.mutation.submitMfaRecoveryRequest({ input: { mfaChallengeToken: '<String>' } }).execute();
```

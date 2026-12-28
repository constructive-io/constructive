# beginMfaResetSession

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the beginMfaResetSession mutation

## Usage

```typescript
db.mutation.beginMfaResetSession({ input: { mfaChallengeToken: '<String>' } }).execute()
```

## Examples

### Run beginMfaResetSession

```typescript
const result = await db.mutation.beginMfaResetSession({ input: { mfaChallengeToken: '<String>' } }).execute();
```

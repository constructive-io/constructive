# requestSelfServiceMfaReset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the requestSelfServiceMfaReset mutation

## Usage

```typescript
db.mutation.requestSelfServiceMfaReset({ input: { mfaChallengeToken: '<String>' } }).execute()
```

## Examples

### Run requestSelfServiceMfaReset

```typescript
const result = await db.mutation.requestSelfServiceMfaReset({ input: { mfaChallengeToken: '<String>' } }).execute();
```

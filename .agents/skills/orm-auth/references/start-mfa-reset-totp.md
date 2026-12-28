# startMfaResetTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the startMfaResetTotp mutation

## Usage

```typescript
db.mutation.startMfaResetTotp({ input: { resetSessionToken: '<String>' } }).execute()
```

## Examples

### Run startMfaResetTotp

```typescript
const result = await db.mutation.startMfaResetTotp({ input: { resetSessionToken: '<String>' } }).execute();
```

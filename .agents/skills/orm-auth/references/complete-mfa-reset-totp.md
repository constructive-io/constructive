# completeMfaResetTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the completeMfaResetTotp mutation

## Usage

```typescript
db.mutation.completeMfaResetTotp({ input: { resetSessionToken: '<String>', totpValue: '<String>' } }).execute()
```

## Examples

### Run completeMfaResetTotp

```typescript
const result = await db.mutation.completeMfaResetTotp({ input: { resetSessionToken: '<String>', totpValue: '<String>' } }).execute();
```

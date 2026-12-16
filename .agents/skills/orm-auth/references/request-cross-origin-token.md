# requestCrossOriginToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the requestCrossOriginToken mutation

## Usage

```typescript
db.mutation.requestCrossOriginToken({ input: { email: '<String>', origin: '<Origin>', password: '<String>', rememberMe: '<Boolean>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run requestCrossOriginToken

```typescript
const result = await db.mutation.requestCrossOriginToken({ input: { email: '<String>', origin: '<Origin>', password: '<String>', rememberMe: '<Boolean>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

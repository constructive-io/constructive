# _secretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the _secretsSet mutation

## Usage

```typescript
db.mutation._secretsSet({ input: '<_SecretsSetInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run _secretsSet

```typescript
const result = await db.mutation._secretsSet({ input: '<_SecretsSetInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

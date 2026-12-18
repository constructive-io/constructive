# enableTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the enableTotp mutation

## Usage

```typescript
db.mutation.enableTotp({ input: '<EnableTotpInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run enableTotp

```typescript
const result = await db.mutation.enableTotp({ input: '<EnableTotpInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

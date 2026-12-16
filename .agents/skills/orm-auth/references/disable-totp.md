# disableTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the disableTotp mutation

## Usage

```typescript
db.mutation.disableTotp({ input: { totpValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run disableTotp

```typescript
const result = await db.mutation.disableTotp({ input: { totpValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

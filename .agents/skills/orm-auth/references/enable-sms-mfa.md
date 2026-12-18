# enableSmsMfa

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the enableSmsMfa mutation

## Usage

```typescript
db.mutation.enableSmsMfa({ input: '<EnableSmsMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run enableSmsMfa

```typescript
const result = await db.mutation.enableSmsMfa({ input: '<EnableSmsMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

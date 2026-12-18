# seedAppLimitCapsDefaults

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the seedAppLimitCapsDefaults mutation

## Usage

```typescript
db.mutation.seedAppLimitCapsDefaults({ input: { defaults: '<JSON>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run seedAppLimitCapsDefaults

```typescript
const result = await db.mutation.seedAppLimitCapsDefaults({ input: { defaults: '<JSON>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

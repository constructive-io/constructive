# enableEmailMfa

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the enableEmailMfa mutation

## Usage

```typescript
db.mutation.enableEmailMfa({ input: '<EnableEmailMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run enableEmailMfa

```typescript
const result = await db.mutation.enableEmailMfa({ input: '<EnableEmailMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

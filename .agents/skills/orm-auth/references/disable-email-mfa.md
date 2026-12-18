# disableEmailMfa

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the disableEmailMfa mutation

## Usage

```typescript
db.mutation.disableEmailMfa({ input: '<DisableEmailMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run disableEmailMfa

```typescript
const result = await db.mutation.disableEmailMfa({ input: '<DisableEmailMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

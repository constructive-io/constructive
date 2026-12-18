# platformFunctionInvocationsCreatePage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformFunctionInvocationsCreatePage mutation

## Usage

```typescript
db.mutation.platformFunctionInvocationsCreatePage({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformFunctionInvocationsCreatePage

```typescript
const result = await db.mutation.platformFunctionInvocationsCreatePage({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

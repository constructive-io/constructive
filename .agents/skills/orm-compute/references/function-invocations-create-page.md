# functionInvocationsCreatePage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the functionInvocationsCreatePage mutation

## Usage

```typescript
db.mutation.functionInvocationsCreatePage({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run functionInvocationsCreatePage

```typescript
const result = await db.mutation.functionInvocationsCreatePage({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

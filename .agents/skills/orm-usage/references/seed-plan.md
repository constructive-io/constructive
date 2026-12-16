# seedPlan

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the seedPlan mutation

## Usage

```typescript
db.mutation.seedPlan({ input: { planConfig: '<JSON>', planName: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run seedPlan

```typescript
const result = await db.mutation.seedPlan({ input: { planConfig: '<JSON>', planName: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

# seedMeterDefaults

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the seedMeterDefaults mutation

## Usage

```typescript
db.mutation.seedMeterDefaults({ input: { defaults: '<JSON>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run seedMeterDefaults

```typescript
const result = await db.mutation.seedMeterDefaults({ input: { defaults: '<JSON>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

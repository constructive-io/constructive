# seedOrgLimitDefaults

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the seedOrgLimitDefaults mutation

## Usage

```typescript
db.mutation.seedOrgLimitDefaults({ input: { defaults: '<JSON>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run seedOrgLimitDefaults

```typescript
const result = await db.mutation.seedOrgLimitDefaults({ input: { defaults: '<JSON>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

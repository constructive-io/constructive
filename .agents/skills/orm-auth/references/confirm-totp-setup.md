# confirmTotpSetup

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the confirmTotpSetup mutation

## Usage

```typescript
db.mutation.confirmTotpSetup({ input: { totpValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run confirmTotpSetup

```typescript
const result = await db.mutation.confirmTotpSetup({ input: { totpValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

# acceptAppInvite

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the acceptAppInvite mutation

## Usage

```typescript
db.mutation.acceptAppInvite({ input: { inviteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run acceptAppInvite

```typescript
const result = await db.mutation.acceptAppInvite({ input: { inviteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

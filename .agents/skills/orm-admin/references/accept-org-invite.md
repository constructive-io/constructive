# acceptOrgInvite

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the acceptOrgInvite mutation

## Usage

```typescript
db.mutation.acceptOrgInvite({ input: { inviteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run acceptOrgInvite

```typescript
const result = await db.mutation.acceptOrgInvite({ input: { inviteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

# submitOrgInviteCode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the submitOrgInviteCode mutation

## Usage

```typescript
db.mutation.submitOrgInviteCode({ input: { token: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run submitOrgInviteCode

```typescript
const result = await db.mutation.submitOrgInviteCode({ input: { token: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

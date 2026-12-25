# mintTenantOwnerHandoff

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved.

## Usage

```typescript
const { mutate } = useMintTenantOwnerHandoffMutation({ selection: { fields: { code: true, deviceApprovalRequired: true, deviceToken: true, mfaChallengeToken: true, mfaRequired: true, mfaSetupRequired: true, userId: true } } }); mutate({ input: { codeChallenge: '<String>', databaseId: '<UUID>', deviceToken: '<String>' } });
```

## Examples

### Use useMintTenantOwnerHandoffMutation

```typescript
const { mutate, isPending } = useMintTenantOwnerHandoffMutation({ selection: { fields: { code: true, deviceApprovalRequired: true, deviceToken: true, mfaChallengeToken: true, mfaRequired: true, mfaSetupRequired: true, userId: true } } });
mutate({ input: { codeChallenge: '<String>', databaseId: '<UUID>', deviceToken: '<String>' } });
```

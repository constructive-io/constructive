# mintTenantOwnerHandoff

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved.

## Usage

```typescript
db.mutation.mintTenantOwnerHandoff({ input: { codeChallenge: '<String>', databaseId: '<UUID>', deviceToken: '<String>' } }).execute()
```

## Examples

### Run mintTenantOwnerHandoff

```typescript
const result = await db.mutation.mintTenantOwnerHandoff({ input: { codeChallenge: '<String>', databaseId: '<UUID>', deviceToken: '<String>' } }).execute();
```

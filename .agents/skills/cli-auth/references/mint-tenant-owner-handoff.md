# mintTenantOwnerHandoff

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved.

## Usage

```bash
csdk mint-tenant-owner-handoff --input.clientMutationId <String> --input.codeChallenge <String> --input.databaseId <UUID> --input.deviceToken <String>
```

## Examples

### Run mintTenantOwnerHandoff

```bash
csdk mint-tenant-owner-handoff --input.clientMutationId <String> --input.codeChallenge <String> --input.databaseId <UUID> --input.deviceToken <String>
```

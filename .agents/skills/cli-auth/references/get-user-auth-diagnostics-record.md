# getUserAuthDiagnosticsRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for GetUserAuthDiagnosticsRecord records via csdk CLI

## Usage

```bash
csdk get-user-auth-diagnostics-record list
csdk get-user-auth-diagnostics-record list --where.<field>.<op> <value> --orderBy <values>
csdk get-user-auth-diagnostics-record list --limit 10 --after <cursor>
csdk get-user-auth-diagnostics-record find-first --where.<field>.<op> <value>
csdk get-user-auth-diagnostics-record get --id <UUID>
csdk get-user-auth-diagnostics-record update --id <UUID> [--backupCodesCount <Int>] [--connectedProviders <String>] [--emailMfaEnabled <Boolean>] [--mfaEnrolledAt <Datetime>] [--mfaLastUsedAt <Datetime>] [--mfaResetAvailableAt <Datetime>] [--mfaResetExpiresAt <Datetime>] [--mfaResetPending <Boolean>] [--mfaResetRequestId <UUID>] [--mfaResetRequestedAt <Datetime>] [--mfaResetRequestedBy <UUID>] [--passkeyCount <Int>] [--signInLockedUntil <Datetime>] [--smsMfaEnabled <Boolean>] [--totpEnabled <Boolean>] [--userId <UUID>] [--verifiedEmailCount <Int>] [--verifiedPhoneCount <Int>]
csdk get-user-auth-diagnostics-record delete --id <UUID>
```

## Examples

### List getUserAuthDiagnosticsRecord records

```bash
csdk get-user-auth-diagnostics-record list
```

### List getUserAuthDiagnosticsRecord records with pagination

```bash
csdk get-user-auth-diagnostics-record list --limit 10 --offset 0
```

### List getUserAuthDiagnosticsRecord records with cursor pagination

```bash
csdk get-user-auth-diagnostics-record list --limit 10 --after <cursor>
```

### Find first matching getUserAuthDiagnosticsRecord

```bash
csdk get-user-auth-diagnostics-record find-first --where.id.equalTo <value>
```

### List getUserAuthDiagnosticsRecord records with field selection

```bash
csdk get-user-auth-diagnostics-record list --select id,id
```

### List getUserAuthDiagnosticsRecord records with filtering and ordering

```bash
csdk get-user-auth-diagnostics-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a getUserAuthDiagnosticsRecord by id

```bash
csdk get-user-auth-diagnostics-record get --id <value>
```

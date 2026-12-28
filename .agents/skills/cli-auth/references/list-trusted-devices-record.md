# listTrustedDevicesRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for ListTrustedDevicesRecord records via csdk CLI

## Usage

```bash
csdk list-trusted-devices-record list
csdk list-trusted-devices-record list --where.<field>.<op> <value> --orderBy <values>
csdk list-trusted-devices-record list --limit 10 --after <cursor>
csdk list-trusted-devices-record find-first --where.<field>.<op> <value>
csdk list-trusted-devices-record get --id <UUID>
csdk list-trusted-devices-record update --id <UUID> [--label <String>] [--lastSeenAt <Datetime>] [--trustExpiresAt <Datetime>] [--trustedAt <Datetime>] [--userAgent <String>]
csdk list-trusted-devices-record delete --id <UUID>
```

## Examples

### List listTrustedDevicesRecord records

```bash
csdk list-trusted-devices-record list
```

### List listTrustedDevicesRecord records with pagination

```bash
csdk list-trusted-devices-record list --limit 10 --offset 0
```

### List listTrustedDevicesRecord records with cursor pagination

```bash
csdk list-trusted-devices-record list --limit 10 --after <cursor>
```

### Find first matching listTrustedDevicesRecord

```bash
csdk list-trusted-devices-record find-first --where.id.equalTo <value>
```

### List listTrustedDevicesRecord records with field selection

```bash
csdk list-trusted-devices-record list --select id,id
```

### List listTrustedDevicesRecord records with filtering and ordering

```bash
csdk list-trusted-devices-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a listTrustedDevicesRecord by id

```bash
csdk list-trusted-devices-record get --id <value>
```

# field

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for Field records via csdk CLI

## Usage

```bash
csdk field list
csdk field list --where.<field>.<op> <value> --orderBy <values>
csdk field list --limit 10 --after <cursor>
csdk field find-first --where.<field>.<op> <value>
csdk field get --id <UUID>
csdk field create --name <String> --tableId <UUID> --type <JSON> [--apiRequired <Boolean>] [--category <ObjectCategory>] [--chk <JSON>] [--chkExpr <JSON>] [--databaseId <UUID>] [--defaultValue <JSON>] [--description <String>] [--fieldOrder <Int>] [--generationExpression <JSON>] [--generationType <String>] [--identityGeneration <String>] [--identityOptions <JSON>] [--immutable <String>] [--isRequired <Boolean>] [--label <String>] [--max <Float>] [--min <Float>] [--regexp <String>] [--smartTags <JSON>] [--tags <String>]
csdk field update --id <UUID> [--apiRequired <Boolean>] [--category <ObjectCategory>] [--chk <JSON>] [--chkExpr <JSON>] [--databaseId <UUID>] [--defaultValue <JSON>] [--description <String>] [--fieldOrder <Int>] [--generationExpression <JSON>] [--generationType <String>] [--identityGeneration <String>] [--identityOptions <JSON>] [--immutable <String>] [--isRequired <Boolean>] [--label <String>] [--max <Float>] [--min <Float>] [--name <String>] [--regexp <String>] [--smartTags <JSON>] [--tableId <UUID>] [--tags <String>] [--type <JSON>]
csdk field delete --id <UUID>
```

## Examples

### List field records

```bash
csdk field list
```

### List field records with pagination

```bash
csdk field list --limit 10 --offset 0
```

### List field records with cursor pagination

```bash
csdk field list --limit 10 --after <cursor>
```

### Find first matching field

```bash
csdk field find-first --where.id.equalTo <value>
```

### List field records with field selection

```bash
csdk field list --select id,id
```

### List field records with filtering and ordering

```bash
csdk field list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a field

```bash
csdk field create --name <String> --tableId <UUID> --type <JSON> [--apiRequired <Boolean>] [--category <ObjectCategory>] [--chk <JSON>] [--chkExpr <JSON>] [--databaseId <UUID>] [--defaultValue <JSON>] [--description <String>] [--fieldOrder <Int>] [--generationExpression <JSON>] [--generationType <String>] [--identityGeneration <String>] [--identityOptions <JSON>] [--immutable <String>] [--isRequired <Boolean>] [--label <String>] [--max <Float>] [--min <Float>] [--regexp <String>] [--smartTags <JSON>] [--tags <String>]
```

### Get a field by id

```bash
csdk field get --id <value>
```

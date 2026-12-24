# orgAgent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgent records via csdk CLI

## Usage

```bash
csdk org-agent list
csdk org-agent list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent list --limit 10 --after <cursor>
csdk org-agent find-first --where.<field>.<op> <value>
csdk org-agent get --id <UUID>
csdk org-agent create --entityId <UUID> --name <String> [--config <JSON>] [--isEphemeral <Boolean>] [--ownerId <UUID>] [--parentId <UUID>] [--personaId <UUID>] [--profilePicture <Image>] [--status <String>] [--systemPrompt <String>]
csdk org-agent update --id <UUID> [--config <JSON>] [--entityId <UUID>] [--isEphemeral <Boolean>] [--name <String>] [--ownerId <UUID>] [--parentId <UUID>] [--personaId <UUID>] [--profilePicture <Image>] [--status <String>] [--systemPrompt <String>]
csdk org-agent delete --id <UUID>
```

## Examples

### List orgAgent records

```bash
csdk org-agent list
```

### List orgAgent records with pagination

```bash
csdk org-agent list --limit 10 --offset 0
```

### List orgAgent records with cursor pagination

```bash
csdk org-agent list --limit 10 --after <cursor>
```

### Find first matching orgAgent

```bash
csdk org-agent find-first --where.id.equalTo <value>
```

### List orgAgent records with field selection

```bash
csdk org-agent list --select id,id
```

### List orgAgent records with filtering and ordering

```bash
csdk org-agent list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgent

```bash
csdk org-agent create --entityId <UUID> --name <String> [--config <JSON>] [--isEphemeral <Boolean>] [--ownerId <UUID>] [--parentId <UUID>] [--personaId <UUID>] [--profilePicture <Image>] [--status <String>] [--systemPrompt <String>]
```

### Get a orgAgent by id

```bash
csdk org-agent get --id <value>
```

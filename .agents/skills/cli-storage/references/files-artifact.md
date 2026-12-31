# filesArtifact

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for FilesArtifact records via csdk CLI

## Usage

```bash
csdk files-artifact list
csdk files-artifact list --where.<field>.<op> <value> --orderBy <values>
csdk files-artifact list --limit 10 --after <cursor>
csdk files-artifact find-first --where.<field>.<op> <value>
csdk files-artifact get --id <UUID>
csdk files-artifact update --id <UUID> [--actorId <UUID>] [--content <String>] [--data <JSON>] [--databaseId <UUID>] [--error <String>] [--filesId <UUID>] [--isPublic <Boolean>] [--kind <String>] [--langCode <String>] [--model <String>] [--name <String>] [--paramsHash <String>] [--producerVersion <String>] [--provider <String>] [--sourceContentHash <String>] [--status <ArtifactStatus>] [--taskIdentifier <String>]
csdk files-artifact delete --id <UUID>
```

## Examples

### List filesArtifact records

```bash
csdk files-artifact list
```

### List filesArtifact records with pagination

```bash
csdk files-artifact list --limit 10 --offset 0
```

### List filesArtifact records with cursor pagination

```bash
csdk files-artifact list --limit 10 --after <cursor>
```

### Find first matching filesArtifact

```bash
csdk files-artifact find-first --where.id.equalTo <value>
```

### List filesArtifact records with field selection

```bash
csdk files-artifact list --select id,id
```

### List filesArtifact records with filtering and ordering

```bash
csdk files-artifact list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a filesArtifact by id

```bash
csdk files-artifact get --id <value>
```

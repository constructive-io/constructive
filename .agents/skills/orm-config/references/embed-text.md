# embedText

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

## Usage

```typescript
db.query.embedText({ text: '<String>' }).execute()
```

## Examples

### Run embedText

```typescript
const result = await db.query.embedText({ text: '<String>' }).execute();
```

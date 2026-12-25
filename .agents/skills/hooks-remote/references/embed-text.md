# embedText

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

## Usage

```typescript
useEmbedTextQuery({ variables: { text: '<String>' }, selection: { fields: { dimensions: true, vector: true } } })
```

## Examples

### Use useEmbedTextQuery

```typescript
const { data, isLoading } = useEmbedTextQuery({ variables: { text: '<String>' }, selection: { fields: { dimensions: true, vector: true } } });
```

# authContext

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query query hook for authContext

## Usage

```typescript
useAuthContextQuery({ selection: { fields: { hasPassword: true, sessionMethod: true, sessionProvider: true } } })
```

## Examples

### Use useAuthContextQuery

```typescript
const { data, isLoading } = useAuthContextQuery({ selection: { fields: { hasPassword: true, sessionMethod: true, sessionProvider: true } } });
```

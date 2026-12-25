# stepUpOptionsRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for StepUpOptionsRecord data operations

## Usage

```typescript
useStepUpOptionsQuery({ selection: { fields: { acceptsShortcuts: true, attribute: true, channel: true, method: true, serverVerified: true } } })
```

## Examples

### List all stepUpOptions

```typescript
const { data, isLoading } = useStepUpOptionsQuery({
  selection: { fields: { acceptsShortcuts: true, attribute: true, channel: true, method: true, serverVerified: true } },
});
```

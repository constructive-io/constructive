# platformSecretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformSecretsSet mutation

## Usage

```typescript
db.mutation.platformSecretsSet({ input: '<PlatformSecretsSetInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformSecretsSet

```typescript
const result = await db.mutation.platformSecretsSet({ input: '<PlatformSecretsSetInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

# refreshAccessToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the refreshAccessToken mutation

## Usage

```typescript
db.mutation.refreshAccessToken({ input: { token: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run refreshAccessToken

```typescript
const result = await db.mutation.refreshAccessToken({ input: { token: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

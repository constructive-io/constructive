# ragQuery

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

## Usage

```typescript
db.query.ragQuery({ contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }).execute()
```

## Examples

### Run ragQuery

```typescript
const result = await db.query.ragQuery({ contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }).execute();
```

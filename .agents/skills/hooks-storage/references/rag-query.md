# ragQuery

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

## Usage

```typescript
useRagQueryQuery({ variables: { contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }, selection: { fields: { answer: true, tokensUsed: true } } })
```

## Examples

### Use useRagQueryQuery

```typescript
const { data, isLoading } = useRagQueryQuery({ variables: { contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }, selection: { fields: { answer: true, tokensUsed: true } } });
```

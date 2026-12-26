# Generated GraphQL SDK

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Overview

- **Tables:** 17
- **Custom queries:** 10
- **Custom mutations:** 66

**Generators:** ORM, React Query

**Endpoint:** the ORM client and the hooks take an endpoint or adapter from the caller; a generated CLI reads the endpoints of its active context, with the configured endpoint as its default.

## Modules

### ORM Client (`./orm`)

Prisma-like ORM client for programmatic GraphQL access.

```typescript
import { createClient } from './orm';

const db = createClient({
  endpoint: '<graphql-endpoint>',
});
```

See [orm/README.md](./orm/README.md) for full API reference.

### React Query Hooks (`./hooks`)

Type-safe React Query hooks for data fetching and mutations.

```typescript
import { configure } from './hooks';
import { useCarsQuery } from './hooks';

configure({ endpoint: '<graphql-endpoint>' });
```

See [hooks/README.md](./hooks/README.md) for full hook reference.

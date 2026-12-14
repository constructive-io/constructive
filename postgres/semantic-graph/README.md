# Semantic graph compiler

An experimental, fixed-mapping compiler for the [PGPM semantic CRM example](../../examples/semantic-graph/). Compile a bounded neighborhood request with `compileNeighborhood`, run the parameterized query as the caller through PostgreSQL's row-level security, and pass the rows to `toJsonLd`.

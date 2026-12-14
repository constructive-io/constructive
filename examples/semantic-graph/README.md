# Semantic graph prototype

A read-only JSON-LD graph over three ordinary PostgreSQL relations: CRM contacts, companies, and current affiliations. The PGPM module uses a **synthetic** slice of the [Agentic CRM model](https://github.com/constructive-io/constructive-db/tree/main/packages/blueprints/blueprints/agentic_crm); it does not require the platform or read real CRM data.

## Try it

Start at **Alice Chen** with **2 hops** and **Both directions**:

1. **Atlas member** sees Fieldwork Studio and Kai Reed.
2. **Atlas lead** also sees Signal Lab and Devon Vale, whose path runs through Signal Lab.
3. **Beacon member** sees nothing at the Atlas start. Choose **Alice Diaz · Beacon** to see its own graph.

Download the visible graph as JSON-LD. These viewers are intentionally selectable; the demo does not authenticate users. Never point it at production data.

## Run locally

Requirements: Node.js 22+, pnpm, PGPM, and PostgreSQL 15+ (for invoker views). From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @constructive-io/examples-semantic-graph... run build
cd examples/semantic-graph
```

Use a disposable PostgreSQL instance. With admin `PGHOST`, `PGPORT`, `PGUSER`, and `PGPASSWORD` set (or run `pgpm docker start` and `eval "$(pgpm env)"`):

```sh
pgpm admin-users bootstrap --yes
pgpm deploy --yes --createdb --package semantic-crm --database semantic_graph_demo
pgpm verify --yes --package semantic-crm --database semantic_graph_demo
createuser --pwprompt semantic_graph_preview
psql -d semantic_graph_demo -c 'GRANT authenticated TO semantic_graph_preview'
```

Switch to the **non-admin** login as the server process. Set `PGPASSWORD` to the password entered above, keeping the existing host and port:

```sh
PGDATABASE=semantic_graph_demo PGUSER=semantic_graph_preview pnpm start
```

Open <http://localhost:4173>. The graph endpoint returns `application/ld+json`, for example:

```sh
curl 'http://localhost:4173/api/graph?actor=member&root=urn%3Acrm%3Aatlas%3Aperson%3Aalice&depth=2'
```

For integration tests, switch back to the disposable database admin connection and run `pnpm test`. The tests deploy the PGPM fixture through `pgsql-test` into an isolated database. To remove the demo schema from the live demo database, run `pgpm revert --yes --package semantic-crm --database semantic_graph_demo` as its migration owner.

## How it works

The [PGPM module](database/) owns base tables, RLS policies, two invoker views, and sample rows. The [TypeScript compiler](../../postgres/semantic-graph/) accepts an absolute IRI, the `worksFor` predicate, direction and a hop limit, then binds them into recursive PostgreSQL SQL. The link policy checks both endpoints in the current transaction, so paths and exports cannot cross a node the caller cannot read. The HTTP adapter uses `pg-query-context` to scope the demo role, actor, and statement timeout to a transaction. JSON-LD uses an explicit local context and treats `worksFor` values as resource IRIs, not literal strings.

This prototype has one predicate, one mapping, a bounded result, and no writes. It does not compile arbitrary JSON-LD or SHACL, provide SPARQL, or replace the platform's real identity and authorization path.

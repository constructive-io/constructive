/**
 * Simple GraphQL HTTP client with pagination and authentication support.
 * Used by the GraphQL export flow to fetch data from the Constructive GraphQL API.
 */

import {
  assertMetaQuery,
  assessMetaContract,
  buildListDocument,
  buildMetaDocument,
  createTableModelResolver,
  type GraphQLExecutor,
  META_CAPABILITY_INTROSPECTION_DOCUMENT,
  type MetaCapabilityIntrospectionQuery,
  type MetaQuery,
  type TableModel,
  TableModelError,
  type TableModelResolver
} from '@constructive-io/data';
import { Kind, parse, print, visit } from 'graphql';

/** The shared `_meta` document, without the parts of a table that an older server does not have. */
const metaDocumentFor = (missing: string[]): string =>
  print(visit(parse(String(buildMetaDocument())), {
    Field(node) {
      if (node.name.value !== 'tables') return undefined;
      return {
        ...node,
        selectionSet: {
          ...node.selectionSet,
          selections: node.selectionSet.selections.filter(
            (selection) => selection.kind !== Kind.FIELD || !missing.includes(`MetaTable.${selection.name.value}`)
          )
        }
      };
    }
  }));

interface GraphQLClientOptions {
  endpoint: string;
  token?: string;
  headers?: Record<string, string>;
}

interface GraphQLResponse<T = any> {
  data?: T;
  errors?: Array<{ message: string; locations?: Array<{ line: number; column: number }> }>;
}

export class GraphQLClient {
  private endpoint: string;
  private defaultHeaders: Record<string, string>;
  private tables?: Promise<TableModelResolver>;

  constructor({ endpoint, token, headers }: GraphQLClientOptions) {
    this.endpoint = endpoint;
    this.defaultHeaders = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    };
  }

  /**
   * Execute a single GraphQL query with retry for transient network errors.
   */
  async query<T = any>(
    queryString: string,
    variables?: Record<string, unknown>,
    retries = 3
  ): Promise<T> {
    const body: Record<string, unknown> = { query: queryString };
    if (variables) {
      body.variables = variables;
    }

    let lastError: Error | undefined;
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        const response = await fetch(this.endpoint, {
          method: 'POST',
          headers: this.defaultHeaders,
          body: JSON.stringify(body)
        });

        // Try to parse JSON even on non-200 responses (GraphQL servers often
        // return 400 with a JSON body containing error details)
        let json: GraphQLResponse<T>;
        try {
          json = (await response.json()) as GraphQLResponse<T>;
        } catch {
          if (!response.ok) {
            const hint = response.status === 404
              ? `\n  Hint: Check that the API is configured for this endpoint and required headers (e.g. X-Meta-Schema) are set.`
              : '';
            throw new Error(`GraphQL request failed: ${response.status} ${response.statusText} at ${this.endpoint}${hint}`);
          }
          throw new Error(`GraphQL response is not valid JSON (got ${response.headers.get('content-type') || 'unknown content-type'}) from ${this.endpoint}.\n  Hint: The endpoint may be serving a different app (e.g. Next.js dashboard). Try using http://[::1]:<port>/graphql to target the GraphQL server directly.`);
        }

        if (json.errors?.length) {
          const messages = json.errors.map(e => e.message).join('; ');
          throw new Error(`GraphQL errors: ${messages}`);
        }

        if (!response.ok) {
          const hint = response.status === 404
            ? `\n  Hint: Check that the API is configured for this endpoint and required headers (e.g. X-Meta-Schema) are set.`
            : '';
          throw new Error(`GraphQL request failed: ${response.status} ${response.statusText} at ${this.endpoint}${hint}`);
        }

        if (!json.data) {
          throw new Error('GraphQL response missing data');
        }

        return json.data;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const cause = (lastError as any).cause;
        const isTransient = cause?.code === 'ECONNRESET' ||
          cause?.code === 'ECONNREFUSED' ||
          cause?.code === 'UND_ERR_SOCKET' ||
          lastError.message.includes('fetch failed');

        if (isTransient && attempt < retries - 1) {
          const delay = Math.min(1000 * Math.pow(2, attempt), 5000);
          console.warn(`  Retry ${attempt + 1}/${retries - 1}: ${cause?.code || lastError.message} — waiting ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
        throw lastError;
      }
    }

    throw lastError;
  }

  private execute: GraphQLExecutor = (document, variables) => this.query(String(document), variables);

  private async loadTables(): Promise<TableModelResolver> {
    const contract = await this.execute<MetaCapabilityIntrospectionQuery>(String(META_CAPABILITY_INTROSPECTION_DOCUMENT));
    const meta = await this.execute<MetaQuery>(metaDocumentFor(assessMetaContract(contract).missing));
    assertMetaQuery(meta);
    return createTableModelResolver(meta);
  }

  /**
   * Model one table of a Constructive API from its `_meta`, which is read once per client.
   * Throws `TableModelError` when the API has no such table.
   */
  async describeTable(schemaName: string, typeName: string): Promise<TableModel> {
    this.tables ??= this.loadTables();
    return (await this.tables).resolve(this.execute, `${schemaName}.${typeName}`);
  }

  /**
   * Fetch all rows of a table, following its cursor across pages.
   * `condition` matches each column against a value, or against any of a list of values.
   */
  async fetchAllNodes<T = Record<string, unknown>>(
    table: TableModel,
    { columns, condition = {}, pageSize = 100 }: {
      columns?: readonly string[];
      condition?: Record<string, string | string[]>;
      pageSize?: number;
    } = {}
  ): Promise<T[]> {
    const where = Object.fromEntries(Object.entries(condition).map(([name, value]) => {
      const filter = table.columns.find((column) => column.name === name)?.filter;
      if (!filter) {
        throw new TableModelError('FILTER_UNAVAILABLE', `${table.name} cannot be filtered by "${name}".`, { tableKey: table.key });
      }
      return [filter.field, Array.isArray(value) ? { in: value } : { equalTo: value }];
    }));
    const sortable = table.columns.some((column) => column.name === 'id' && column.sort);

    const allNodes: T[] = [];
    let after: string | null = null;
    do {
      const list = buildListDocument(table, {
        columns,
        where,
        first: pageSize,
        after,
        orderBy: sortable ? [{ field: 'id', direction: 'asc' }] : [],
        totalCount: false
      });
      const { rows, pageInfo } = list.read(await this.execute(list.source, list.variables));
      allNodes.push(...(rows as T[]));
      after = pageInfo?.hasNextPage ? pageInfo.endCursor : null;
    } while (after);

    return allNodes;
  }
}

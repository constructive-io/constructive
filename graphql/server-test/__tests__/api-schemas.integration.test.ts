/**
 * API schema introspection through the routing server.
 *
 * - Domains tagged `@name constructiveInternalType*` are served as their named
 *   scalars, as stock introspection, codegen and graphile-meta already name
 *   them. Values are still strings; operations must declare variables with the
 *   scalar type instead of `String`.
 * - When introspection does not return one of the API's schemas, the build
 *   fails instead of caching a schema without it. The routing server drops
 *   nonexistent `X-Schemata` entries before building, so the test simulates an
 *   incomplete introspection result by removing an existing schema's namespace.
 *
 * Run tests:
 *   pnpm test -- --testPathPattern=api-schemas.integration
 */

import { graphileCache } from 'graphile-cache';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type {} from 'postgraphile';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(120000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const shared = (...segments: string[]) => path.join(sharedSeedRoot, ...segments);
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const fixture = path.join(__dirname, '..', '__fixtures__', 'seed', 'api-schemas', 'schema.sql');

const databaseId = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const metaSchemas = [
  'catalog_private',
  'routing_public',
  'apps_public',
  'metaschema_public',
  'metaschema_modules_public'
];

/** Removes one namespace from the introspection result before it is checked. */
const omitNamespacePlugin = (schema: string): GraphileConfig.Plugin => ({
  name: 'OmitNamespaceForTestPlugin',
  version: '0.0.0',
  gather: {
    hooks: {
      pgIntrospection_introspection: {
        before: ['IntrospectedSchemasPlugin'],
        callback(_info, event) {
          const namespaces = event.introspection.namespaces;
          const index = namespaces.findIndex((namespace) => namespace.nspname === schema);
          if (index >= 0) namespaces.splice(index, 1);
        }
      }
    }
  }
});

const CONTACTS_BY_EMAIL = (variableType: string) => `
  query ContactsByEmail($email: ${variableType}) {
    contacts(where: { email: { equalTo: $email } }) {
      nodes { id email }
    }
  }
`;

describe('API schemas through the routing server', () => {
  let db: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;

  const post = (schemata: string[], query: string, variables?: Record<string, unknown>) =>
    request
      .post('/graphql')
      .set('X-Database-Id', databaseId)
      .set('X-Schemata', schemata.join(','))
      .send({ query, variables });

  beforeAll(async () => {
    ({ db, request, teardown } = await getConnections(
      {
        schemas: ['api_app'],
        authRole: 'anonymous',
        graphile: { preset: { plugins: [omitNamespacePlugin('api_omitted')] } },
        server: { useRouting: true, api: { isPublic: false, metaSchemas } }
      },
      [
        seed.pgpm(pgpmWorkspace),
        seed.sqlfile([
          shared('app-schemas', 'simple-pets', 'schema.sql'),
          shared('scoped', 'test-data.sql'),
          shared('app-schemas', 'simple-pets', 'test-data.sql'),
          fixture
        ])
      ]
    ));
  });

  afterAll(async () => {
    await teardown();
  });

  beforeEach(() => db.beforeEach());
  afterEach(() => db.afterEach());

  describe('named domain scalars', () => {
    it('serves the column, function and filter with the named scalar', async () => {
      const res = await post(
        ['api_app'],
        `query {
          contact: __type(name: "Contact") { fields { name type { kind ofType { name } } } }
          filter: __type(name: "ContactFilter") { inputFields { name type { name } } }
          root: __type(name: "Query") { fields { name type { name } } }
        }`
      );

      expect(res.body.errors).toBeUndefined();
      const { contact, filter, root } = res.body.data;
      expect(contact.fields.find((field: { name: string }) => field.name === 'email').type).toEqual({
        kind: 'NON_NULL',
        ofType: { name: 'ConstructiveInternalTypeEmail' }
      });
      expect(
        filter.inputFields.find((field: { name: string }) => field.name === 'email').type.name
      ).toBe('ConstructiveInternalTypeEmailFilter');
      expect(
        root.fields.find((field: { name: string }) => field.name === 'contactEmail').type.name
      ).toBe('ConstructiveInternalTypeEmail');
    });

    it('accepts variables of the scalar type and returns plain strings', async () => {
      const res = await post(['api_app'], CONTACTS_BY_EMAIL('ConstructiveInternalTypeEmail!'), {
        email: 'grace@example.com'
      });

      expect(res.body.errors).toBeUndefined();
      expect(res.body.data.contacts.nodes).toEqual([{ id: 2, email: 'grace@example.com' }]);
    });

    it('accepts inline string literals in scalar positions', async () => {
      const res = await post(
        ['api_app'],
        `{
          contacts(where: { email: { equalTo: "ada@example.com" } }) { nodes { id } }
          contactEmail(contactId: 2)
        }`
      );

      expect(res.body.errors).toBeUndefined();
      expect(res.body.data).toEqual({
        contacts: { nodes: [{ id: 1 }] },
        contactEmail: 'grace@example.com'
      });
    });

    it('rejects String variables in scalar positions', async () => {
      const res = await post(['api_app'], CONTACTS_BY_EMAIL('String!'), {
        email: 'grace@example.com'
      });

      expect(res.body.data).toBeUndefined();
      expect(res.body.errors?.[0]?.message).toBe(
        'Variable "$email" of type "String!" used in position expecting type "ConstructiveInternalTypeEmail".'
      );
    });
  });

  describe('API schema missing from introspection', () => {
    it('fails the build, and does not cache it, when a schema is missing from the result', async () => {
      // Each attempt builds again: a failed build is never cached.
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await post(['api_app', 'api_omitted'], '{ __typename }');
        expect(res.body.data).toBeUndefined();
        expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_FAILURE');
      }
      expect(graphileCache.has(`schemata:${databaseId}:api_app,api_omitted`)).toBe(false);
    });

    it('keeps serving APIs whose schemas are all returned', async () => {
      const res = await post(['api_app'], '{ __typename }');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ __typename: 'Query' });
    });
  });
});

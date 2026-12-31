/**
 * Unit tests for generated React Context client provider (hooks-client.ts)
 * and Context resolution in generated React Query hooks.
 */
import * as vm from 'node:vm';

import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as ts from 'typescript';

import { generateClientFile } from '../../core/codegen/client';
import { generateCreateMutationHook } from '../../core/codegen/mutations';
import { generateListQueryHook } from '../../core/codegen/queries';
import type { FieldType, Relations, Table } from '../../types/schema';

interface MockOrmClient {
  endpoint: string;
  headers?: Record<string, string>;
  user: {
    findMany: jest.Mock;
    create: jest.Mock;
  };
}

interface GeneratedHooksClientModule {
  ConstructiveClientProvider: React.ComponentType<{
    client?: MockOrmClient;
    config?: { endpoint: string; headers?: Record<string, string> };
    children?: React.ReactNode;
  }>;
  configure: (config: {
    endpoint: string;
    headers?: Record<string, string>;
  }) => void;
  getClient: () => MockOrmClient;
  useConstructiveClient: () => MockOrmClient;
}

function createMockOrmClient(config: {
  endpoint: string;
  headers?: Record<string, string>;
}): MockOrmClient {
  return {
    endpoint: config.endpoint,
    headers: config.headers,
    user: {
      findMany: jest.fn(() => ({
        unwrap: () => Promise.resolve({ users: { nodes: [] } }),
      })),
      create: jest.fn(() => ({
        unwrap: () => Promise.resolve({ createUser: { user: { id: '1' } } }),
      })),
    },
  };
}

function transpileCjs(source: string): string {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return outputText;
}

function loadGeneratedHooksClient() {
  const content = generateClientFile();
  const outputText = transpileCjs(content);
  const createClient = jest.fn(createMockOrmClient);
  const mod = { exports: {} as Record<string, unknown> };

  vm.runInNewContext(
    outputText,
    {
      exports: mod.exports,
      globalThis,
      module: mod,
      require: (specifier: string) => {
        if (specifier === 'react') {
          return React;
        }
        if (specifier === '../orm') {
          return { createClient };
        }
        if (specifier === '../orm/client') {
          return { GraphQLRequestError: class GraphQLRequestError extends Error {} };
        }
        throw new Error(`Unexpected generated hooks client import: ${specifier}`);
      },
    },
    { filename: 'generated-hooks-client.cjs' },
  );

  return {
    content,
    createClient,
    clientModule: mod.exports as unknown as GeneratedHooksClientModule,
  };
}

const emptyRelations: Relations = {
  belongsTo: [],
  hasOne: [],
  hasMany: [],
  manyToMany: [],
};

const userTable: Table = {
  name: 'User',
  fields: [
    { name: 'id', type: { gqlType: 'UUID', isArray: false } as FieldType },
    { name: 'name', type: { gqlType: 'String', isArray: false } as FieldType },
  ],
  relations: emptyRelations,
  query: {
    all: 'users',
    one: 'user',
    create: 'createUser',
    update: 'updateUser',
    delete: 'deleteUser',
  },
};

function loadGeneratedHookModule(
  source: string,
  clientModule: GeneratedHooksClientModule,
  reactQueryMock: Record<string, unknown>,
): Record<string, any> {
  const outputText = transpileCjs(source);
  const mod = { exports: {} as Record<string, unknown> };

  vm.runInNewContext(
    outputText,
    {
      exports: mod.exports,
      globalThis,
      module: mod,
      require: (specifier: string) => {
        if (specifier === '@tanstack/react-query') {
          return reactQueryMock;
        }
        if (specifier === '../client') {
          return clientModule;
        }
        if (specifier === '../selection') {
          return {
            buildListSelectionArgs: (sel: unknown) => sel ?? {},
            buildSelectionArgs: (sel: unknown) => ({ select: sel }),
          };
        }
        if (specifier === '../query-keys') {
          return {
            userKeys: {
              list: (args: unknown) => ['user', 'list', args],
              lists: () => ['user', 'list'],
            },
          };
        }
        if (specifier === '../mutation-keys') {
          return {
            userMutationKeys: {
              create: () => ['user', 'create'],
            },
          };
        }
        throw new Error(`Unexpected generated hook import: ${specifier}`);
      },
    },
    { filename: 'generated-hook.cjs' },
  );

  return mod.exports;
}

describe('Generated React hooks client Context', () => {
  it('exports ConstructiveClientProvider and useConstructiveClient alongside configure/getClient', () => {
    const { content } = loadGeneratedHooksClient();

    expect(content).toContain('export function ConstructiveClientProvider');
    expect(content).toContain('export function useConstructiveClient');
    expect(content).toContain('export function configure');
    expect(content).toContain('export function getClient');
    expect(content).toContain('export type ConstructiveClientProviderProps');
  });

  it('falls back to global configure() singleton when no provider is mounted', () => {
    const { clientModule } = loadGeneratedHooksClient();
    const { configure, getClient, useConstructiveClient } = clientModule;

    function Consumer() {
      const client = useConstructiveClient();
      return React.createElement('span', null, client.endpoint);
    }

    // Without configure() or a provider, throws a clear error
    expect(() => renderToStaticMarkup(React.createElement(Consumer))).toThrow(
      /ConstructiveClientProvider|configure\(\)/,
    );

    // After configure(), falls back to global singleton
    configure({ endpoint: 'https://global.example/graphql' });
    const html = renderToStaticMarkup(React.createElement(Consumer));
    expect(html).toBe('<span>https://global.example/graphql</span>');
    expect(getClient().endpoint).toBe('https://global.example/graphql');
  });

  it('isolates side-by-side ConstructiveClientProvider instances (platform + tenant)', () => {
    const { clientModule, createClient } = loadGeneratedHooksClient();
    const { ConstructiveClientProvider, configure, useConstructiveClient } =
      clientModule;

    configure({ endpoint: 'https://global.example/graphql' });

    const seen: Record<string, MockOrmClient> = {};
    function Probe({ slot }: { slot: string }) {
      const client = useConstructiveClient();
      seen[slot] = client;
      return React.createElement('div', { 'data-slot': slot }, client.endpoint);
    }

    const platformClient = createMockOrmClient({
      endpoint: 'https://platform.example/graphql',
    });

    const tree = React.createElement(
      React.Fragment,
      null,
      React.createElement(
        ConstructiveClientProvider,
        { client: platformClient },
        React.createElement(Probe, { slot: 'platform' }),
      ),
      React.createElement(
        ConstructiveClientProvider,
        {
          config: {
            endpoint: 'https://tenant-a.example/graphql',
            headers: { 'x-tenant': 'a' },
          },
        },
        React.createElement(Probe, { slot: 'tenantA' }),
      ),
      React.createElement(
        ConstructiveClientProvider,
        {
          config: {
            endpoint: 'https://tenant-b.example/graphql',
            headers: { 'x-tenant': 'b' },
          },
        },
        React.createElement(Probe, { slot: 'tenantB' }),
      ),
      React.createElement(Probe, { slot: 'global' }),
    );

    const html = renderToStaticMarkup(tree);
    expect(html).toContain('https://platform.example/graphql');
    expect(html).toContain('https://tenant-a.example/graphql');
    expect(html).toContain('https://tenant-b.example/graphql');
    expect(html).toContain('https://global.example/graphql');

    expect(seen.platform).toBe(platformClient);
    expect(seen.tenantA.endpoint).toBe('https://tenant-a.example/graphql');
    expect(seen.tenantA.headers).toEqual({ 'x-tenant': 'a' });
    expect(seen.tenantB.endpoint).toBe('https://tenant-b.example/graphql');
    expect(seen.tenantB.headers).toEqual({ 'x-tenant': 'b' });
    expect(seen.global.endpoint).toBe('https://global.example/graphql');

    // Distinct instances; global singleton untouched
    expect(seen.platform).not.toBe(seen.tenantA);
    expect(seen.tenantA).not.toBe(seen.tenantB);
    expect(seen.tenantA).not.toBe(seen.global);
    expect(createClient).toHaveBeenCalledTimes(3); // global + tenantA + tenantB
  });

  it('supports nested ConstructiveClientProvider overriding the client for a subtree', () => {
    const { clientModule } = loadGeneratedHooksClient();
    const { ConstructiveClientProvider, configure, useConstructiveClient } =
      clientModule;

    configure({ endpoint: 'https://global.example/graphql' });

    const seen: Record<string, MockOrmClient> = {};
    function Probe({ slot }: { slot: string }) {
      const client = useConstructiveClient();
      seen[slot] = client;
      return React.createElement('span', { 'data-slot': slot }, client.endpoint);
    }

    const platformClient = createMockOrmClient({
      endpoint: 'https://platform.example/graphql',
    });
    const tenantClient = createMockOrmClient({
      endpoint: 'https://tenant.example/graphql',
    });
    const deepClient = createMockOrmClient({
      endpoint: 'https://deep.example/graphql',
    });

    const tree = React.createElement(
      React.Fragment,
      null,
      React.createElement(Probe, { slot: 'outside' }),
      React.createElement(
        ConstructiveClientProvider,
        { client: platformClient },
        React.createElement(Probe, { slot: 'outerBefore' }),
        React.createElement(
          ConstructiveClientProvider,
          { client: tenantClient },
          React.createElement(Probe, { slot: 'inner' }),
          React.createElement(
            ConstructiveClientProvider,
            { client: deepClient },
            React.createElement(Probe, { slot: 'deep' }),
          ),
        ),
        React.createElement(Probe, { slot: 'outerAfter' }),
      ),
    );

    renderToStaticMarkup(tree);

    expect(seen.outside.endpoint).toBe('https://global.example/graphql');
    expect(seen.outerBefore).toBe(platformClient);
    expect(seen.inner).toBe(tenantClient);
    expect(seen.deep).toBe(deepClient);
    expect(seen.outerAfter).toBe(platformClient);
  });

  it('throws when ConstructiveClientProvider receives neither client nor config', () => {
    const { clientModule } = loadGeneratedHooksClient();
    const { ConstructiveClientProvider } = clientModule;

    expect(() =>
      renderToStaticMarkup(
        React.createElement(ConstructiveClientProvider as any, {}),
      ),
    ).toThrow(/requires either a `client` or `config` prop/);
  });

  it('routes generated query and mutation hooks to the nearest provider client or global fallback', async () => {
    const { clientModule } = loadGeneratedHooksClient();
    const { ConstructiveClientProvider, configure } = clientModule;

    configure({ endpoint: 'https://global.example/graphql' });

    const queryFns: Record<string, () => Promise<unknown>> = {};
    const mutationFns: Record<string, (data: unknown) => Promise<unknown>> = {};
    let currentSlot = '';

    const reactQueryMock = {
      useQuery: (opts: { queryFn: () => Promise<unknown> }) => {
        queryFns[currentSlot] = opts.queryFn;
        return { data: undefined as unknown };
      },
      useMutation: (opts: { mutationFn: (data: unknown) => Promise<unknown> }) => {
        mutationFns[currentSlot] = opts.mutationFn;
        return { mutate: jest.fn() };
      },
      useQueryClient: () => ({ invalidateQueries: jest.fn() }),
    };

    const queryHookFile = generateListQueryHook(userTable, {
      reactQueryEnabled: true,
      useCentralizedKeys: true,
    });
    const mutationHookFile = generateCreateMutationHook(userTable, {
      reactQueryEnabled: true,
      useCentralizedKeys: true,
    });
    expect(queryHookFile).not.toBeNull();
    expect(mutationHookFile).not.toBeNull();

    const { useUsersQuery } = loadGeneratedHookModule(
      queryHookFile!.content,
      clientModule,
      reactQueryMock,
    );
    const { useCreateUserMutation } = loadGeneratedHookModule(
      mutationHookFile!.content,
      clientModule,
      reactQueryMock,
    );

    function HookConsumer({ slot }: { slot: string }) {
      currentSlot = slot;
      useUsersQuery({ selection: { fields: { id: true } } });
      useCreateUserMutation({ selection: { fields: { id: true } } });
      return React.createElement('div', null, slot);
    }

    const platformClient = createMockOrmClient({
      endpoint: 'https://platform.example/graphql',
    });
    const tenantClient = createMockOrmClient({
      endpoint: 'https://tenant.example/graphql',
    });

    renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(HookConsumer, { slot: 'global' }),
        React.createElement(
          ConstructiveClientProvider,
          { client: platformClient },
          React.createElement(HookConsumer, { slot: 'platform' }),
          React.createElement(
            ConstructiveClientProvider,
            { client: tenantClient },
            React.createElement(HookConsumer, { slot: 'tenant' }),
          ),
        ),
      ),
    );

    const globalClient = clientModule.getClient();

    await queryFns.global();
    await mutationFns.global({ name: 'g' });
    expect(globalClient.user.findMany).toHaveBeenCalledTimes(1);
    expect(globalClient.user.create).toHaveBeenCalledTimes(1);
    expect(platformClient.user.findMany).not.toHaveBeenCalled();
    expect(tenantClient.user.findMany).not.toHaveBeenCalled();

    await queryFns.platform();
    await mutationFns.platform({ name: 'p' });
    expect(platformClient.user.findMany).toHaveBeenCalledTimes(1);
    expect(platformClient.user.create).toHaveBeenCalledTimes(1);
    expect(tenantClient.user.findMany).not.toHaveBeenCalled();

    await queryFns.tenant();
    await mutationFns.tenant({ name: 't' });
    expect(tenantClient.user.findMany).toHaveBeenCalledTimes(1);
    expect(tenantClient.user.create).toHaveBeenCalledTimes(1);
  });
});

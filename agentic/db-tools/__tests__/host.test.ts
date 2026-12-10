import { z } from 'zod';

import constructiveDbTools, {
  configureHost,
  createConstructiveDbTools,
  getHost,
  toolSchema
} from '../src';
import { resolveOrgName } from '../src/context';
import { type FakeBackend, startFakeBackend } from './fake-backend';

describe('host configuration', () => {
  it('getHost throws before configureHost', () => {
    expect(() => getHost()).toThrow(/host not configured/i);
  });

  it('configureHost + getHost round-trips', async () => {
    const host = {
      account: () => ({ userId: 'u1', accessToken: 't1' }),
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost:3000/graphql' }),
    };
    configureHost(host);
    expect(getHost()).toBe(host);
    expect((await getHost().account())?.userId).toBe('u1');
  });

  it('createConstructiveDbTools configures the host and returns the tools', () => {
    const host = {
      account: (): null => null,
      backendConfig: (): null => null,
    };
    expect(createConstructiveDbTools(host)).toBe(constructiveDbTools);
    expect(getHost()).toBe(host);
  });
});

describe('toolSchema', () => {
  it('emits plain JSON Schema without a $schema marker', () => {
    const schema = toolSchema(
      z.object({
        table_name: z.string().describe('Table name'),
        rows: z.array(z.record(z.string(), z.unknown())).optional(),
      }),
    ) as unknown as Record<string, unknown>;

    expect(schema.$schema).toBeUndefined();
    expect(schema.type).toBe('object');
    const props = schema.properties as Record<string, Record<string, unknown>>;
    expect(props.table_name).toMatchObject({ type: 'string', description: 'Table name' });
    expect(schema.required).toEqual(['table_name']);
  });
});

describe('constructiveDbTools', () => {
  it('is the 29 db tools, harness-neutral', () => {
    expect(constructiveDbTools.map((tool) => tool.name)).toEqual([
      'provision_database',
      'replace_database',
      'describe_schema',
      'get_endpoints',
      'list_templates',
      'provision_blueprint',
      'add_relation',
      'delete_table',
      'create_field',
      'update_field',
      'retype_field',
      'delete_field',
      'add_policies',
      'apply_template',
      'create_template',
      'update_template',
      'delete_template',
      'add_records',
      'update_records',
      'delete_records',
      'list_records',
      'list_entity_types',
      'create_entity_type',
      'delete_entity_type',
      'create_api_key',
      'run_codegen',
      'explain_access',
      'set_access',
      'describe_policy_type',
      'describe_node_type',
    ]);
    for (const tool of constructiveDbTools) {
      expect(typeof tool.execute).toBe('function');
      expect(tool.parameters).toBeDefined();
    }
  });
});

describe('resolveOrgName', () => {
  let backend: FakeBackend;
  beforeEach(async () => {
    backend = await startFakeBackend(() => ({ data: { users: { nodes: [{ displayName: 'Acme', username: 'acme' }] } } }));
  });
  afterEach(async () => {
    await backend.close();
  });

  it('asks the auth endpoint the host names', async () => {
    configureHost({
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint('graphql.localhost'), authEndpoint: backend.endpoint('identity.localhost') }),
    });
    expect(await resolveOrgName('owner-1')).toBe('Acme');
    expect(backend.requests.map((request) => request.host.split(':')[0])).toEqual(['identity.localhost']);
  });

  it('does not use a bearer issued for another backend', async () => {
    configureHost({
      account: async () => ({ userId: 'ME', accessToken: 'account-bearer', backend: { apiEndpoint: backend.endpoint('other.localhost') } }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint('graphql.localhost'), authEndpoint: backend.endpoint('identity.localhost') }),
    });
    expect(await resolveOrgName('owner-1')).toBeUndefined();
    expect(backend.requests).toEqual([]);
  });

  it('sends the bearer nowhere when the host names no auth endpoint and the api host gives none to derive', async () => {
    configureHost({
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint('graphql.localhost') }),
    });
    expect(await resolveOrgName('owner-1')).toBeUndefined();
    expect(backend.requests).toEqual([]);
  });
});

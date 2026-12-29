import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { AnyHarnessTool } from '@agentic-kit/harness';

import { blueprintDefinitionShape, constructiveDbTools, constructiveGateDeps } from '../src';
import { configureHost } from '../src/host';
import { APP_PUBLIC_PHYSICAL, DATABASE_ID, type FakeBackend, type GraphQLAnswer, projectAnswer, startFakeBackend, testEndpointHost, writeBinding, writeEndpointsFile } from './fake-backend';

type Field = { id: string; name: string; tableId: string; type: { name: string }; isRequired: boolean; defaultValue: string | null };
type PolicyRow = {
  tableId: string;
  name?: string;
  policyType: string;
  privilege: string;
  permissive: boolean;
  granteeName: string;
  disabled: boolean;
  data: Record<string, unknown>;
  withCheck?: Record<string, unknown> | null;
};
type TriggerRow = {
  tableId: string;
  name: string;
  event: string;
  functionName: string;
  category: string;
  tags: string[];
  smartTags: Record<string, unknown>;
};

const SCHEMA_ID = 'schema-1';

let backend: FakeBackend;
let cwd: string;
let stored: {
  useRls: boolean;
  fields: Field[];
  policies: PolicyRow[];
  triggers: TriggerRow[];
  entityTypes: Array<{ prefix: string; outMembershipType: number }>;
};
let provisions: Array<Record<string, unknown>>;

const tool = (name: string): AnyHarnessTool => {
  const found = constructiveDbTools.find((entry) => entry.name === name);
  if (!found) throw new Error(`Unknown tool ${name}`);
  return found;
};

const run = (name: string, input: Record<string, unknown>) =>
  tool(name).execute(input, { cwd } as Parameters<AnyHarnessTool['execute']>[1]);

beforeEach(async () => {
  provisions = [];
  stored = {
    useRls: true,
    fields: [
      { id: 'f1', name: 'id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null },
      { id: 'f2', name: 'owner_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null },
      { id: 'f3', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null },
      { id: 'f4', name: 'status', tableId: 't1', type: { name: 'text' }, isRequired: true, defaultValue: 'submitted' },
      { id: 'f5', name: 'approved_by', tableId: 't1', type: { name: 'uuid' }, isRequired: false, defaultValue: null },
      { id: 'f6', name: 'approved_at', tableId: 't1', type: { name: 'timestamptz' }, isRequired: false, defaultValue: null },
    ],
    policies: [],
    triggers: [],
    entityTypes: [{ prefix: 'org', outMembershipType: 2 }],
  };

  backend = await startFakeBackend((request): GraphQLAnswer => {
    const project = projectAnswer(request.query, 'ME');
    if (project) return project;
    const { query, variables } = request;
    if (/\bschemas\b/.test(query)) {
      return { data: { schemas: { nodes: [{ id: SCHEMA_ID, name: 'app_public', schemaName: APP_PUBLIC_PHYSICAL }] } } };
    }
    if (/\btables\b/.test(query)) {
      return { data: { tables: { nodes: [{ id: 't1', name: 'orders', schemaId: SCHEMA_ID, category: 'APP', useRls: stored.useRls }] } } };
    }
    if (/\bfields\b/.test(query)) {
      return { data: { fields: { nodes: stored.fields } } };
    }
    if (/\bpolicies\b/.test(query)) {
      return { data: { policies: { nodes: stored.policies } } };
    }
    if (/\btableGrants\b/.test(query)) {
      return {
        data: {
          tableGrants: {
            nodes: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].map((privilege) => ({
              tableId: 't1',
              privilege,
              granteeName: 'authenticated',
              fieldIds: null as string[] | null,
              isGrant: true,
            })),
          },
        },
      };
    }
    if (/\bderives\b/.test(query)) {
      return { data: { derives: { nodes: [] } } };
    }
    if (/\btriggers\b/.test(query)) {
      return { data: { triggers: { nodes: stored.triggers } } };
    }
    if (/\bentityTypeProvisions\b/.test(query)) {
      return { data: { entityTypeProvisions: { nodes: stored.entityTypes } } };
    }
    if (/\bcreateSecureTableProvision\b/.test(query)) {
      const input = ((variables as { input?: { secureTableProvision?: Record<string, unknown> } })?.input?.secureTableProvision ?? {}) as Record<string, unknown>;
      provisions.push(input);
      if (Array.isArray(input.policies) && input.policies.length > 0) {
        const rows: PolicyRow[] = [];
        for (const rule of input.policies as Array<{ $type: string; privileges?: string[]; permissive?: boolean; policy_role?: string; data?: Record<string, unknown>; with_check?: Record<string, unknown> }>) {
          for (const priv of rule.privileges ?? []) {
            rows.push({
              tableId: 't1',
              name: `${(rule.policy_role ?? 'authenticated').slice(0, 4)}_${priv.slice(0, 3)}_${rule.$type.replace(/^Authz/, '').toLowerCase()}`,
              policyType: rule.$type,
              privilege: priv.toUpperCase(),
              permissive: rule.permissive !== false,
              granteeName: rule.policy_role ?? 'authenticated',
              disabled: false,
              data: rule.data ?? {},
              withCheck: rule.with_check ?? null,
            });
          }
        }
        stored.policies = Array.isArray(input.owns) && input.owns.includes('policies') ? rows : [...stored.policies, ...rows];
      }
      if (Array.isArray(input.nodes)) {
        for (const node of input.nodes as Array<{ $type?: string; data?: Record<string, unknown> }>) {
          if (node.$type === 'AuthzColumnSecurity' && node.data) {
            const def = node.data;
            const cols = (def.columns as string[]) ?? [];
            const base = `orders_acs_${cols.join('_')}`;
            stored.triggers = stored.triggers.filter((t) => !t.name.startsWith(base));
            if (def.rule !== 'transition') {
              stored.triggers.push({
                tableId: 't1',
                name: `${base}_ins_tg`,
                event: 'INSERT',
                functionName: `${base}_fn`,
                category: 'AUTH',
                tags: ['authz_column_security'],
                smartTags: { authzColumnSecurity: def },
              });
            }
            stored.triggers.push({
              tableId: 't1',
              name: `${base}_upd_tg`,
              event: 'UPDATE',
              functionName: `${base}_fn`,
              category: 'AUTH',
              tags: ['authz_column_security'],
              smartTags: { authzColumnSecurity: def },
            });
          }
        }
      }
      return { data: { createSecureTableProvision: { secureTableProvision: { id: 'stp-1' } } } };
    }
    return { data: {} };
  });

  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-wc-'));
  writeBinding(cwd, { database: { id: DATABASE_ID, name: 'orders_app' } });
  writeEndpointsFile(cwd, backend.endpoint('api-orders.localhost'));
  configureHost({
    ...testEndpointHost(),
    account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
    backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
    previewToken: async () => ({ accessToken: 'app-user-token', userId: 'U1' }),
  });
});

afterEach(async () => {
  await backend.close();
  rmSync(cwd, { recursive: true, force: true });
});

describe('with_check support in set_access and add_policies', () => {
  it('blueprintDefinitionShape inlines with_check without recursion error', () => {
    const shape = blueprintDefinitionShape({ node: 'n', rule: 'r' });
    expect(shape).toBeDefined();
    expect(shape.type).toBe('object');
  });

  it('set_access accepts an update-only rule with with_check, resolves entity_type, sends it, and reads it back', async () => {
    const result = await run('set_access', {
      table_name: 'orders',
      policies: [
        {
          $type: 'AuthzComposite',
          privileges: ['update'],
          data: {
            AND: [
              { AuthzEntityMembership: { entity_field: 'entity_id', entity_type: 'org' } },
              { AuthzDirectOwner: { entity_field: 'owner_id' } },
            ],
          },
          with_check: {
            $type: 'AuthzComposite',
            data: {
              AND: [
                { AuthzEntityMembership: { entity_field: 'entity_id', entity_type: 'org' } },
                { AuthzDirectOwner: { entity_field: 'owner_id' } },
              ],
            },
          },
        },
      ],
    });

    expect(result.failure).toBeUndefined();
    expect(provisions).toHaveLength(1);
    const sentPolicy = (provisions[0].policies as Array<Record<string, unknown>>)[0];
    expect(sentPolicy.with_check).toEqual({
      $type: 'AuthzComposite',
      data: {
        AND: [
          { AuthzEntityMembership: { entity_field: 'entity_id', membership_type: 2 } },
          { AuthzDirectOwner: { entity_field: 'owner_id' } },
        ],
      },
    });
  });

  it('add_policies accepts an update-only rule with with_check', async () => {
    const result = await run('add_policies', {
      table_name: 'orders',
      policies: [
        {
          $type: 'AuthzDirectOwner',
          privileges: ['update'],
          data: { entity_field: 'owner_id' },
          with_check: {
            $type: 'AuthzDirectOwner',
            data: { entity_field: 'owner_id' },
          },
        },
      ],
    });

    expect(result.failure).toBeUndefined();
    expect(provisions).toHaveLength(1);
    const sentPolicy = (provisions[0].policies as Array<Record<string, unknown>>)[0];
    expect(sentPolicy.with_check).toEqual({
      $type: 'AuthzDirectOwner',
      data: { entity_field: 'owner_id' },
    });
  });

  it.each([
    ['select'],
    ['insert'],
    ['delete'],
    ['select', 'update'],
    ['insert', 'update'],
  ])('refuses with_check when privileges are %j (not update-only)', async (...privileges) => {
    const result = await run('set_access', {
      table_name: 'orders',
      policies: [
        {
          $type: 'AuthzDirectOwner',
          privileges,
          data: { entity_field: 'owner_id' },
          with_check: { $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } },
        },
      ],
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('"with_check" is only allowed on an update-only rule ("privileges": ["update"])'),
    });
    expect(provisions).toHaveLength(0);
  });

  it('refuses invalid Authz data inside with_check before sending any provision', async () => {
    const result = await run('set_access', {
      table_name: 'orders',
      policies: [
        {
          $type: 'AuthzDirectOwner',
          privileges: ['update'],
          data: { entity_field: 'owner_id' },
          with_check: {
            $type: 'AuthzEntityMembership',
            data: { entity_field: 'entity_id', membership_type: 2, bogus_flag: true },
          },
        },
      ],
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('bogus_flag'),
    });
    expect(provisions).toHaveLength(0);
  });

  it('refuses unknown $type inside with_check with nearest-name suggestion', async () => {
    const result = await run('set_access', {
      table_name: 'orders',
      policies: [
        {
          $type: 'AuthzDirectOwner',
          privileges: ['update'],
          data: { entity_field: 'owner_id' },
          with_check: {
            $type: 'AuthzDirectOwnr',
            data: { entity_field: 'owner_id' },
          },
        },
      ],
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('did you mean "AuthzDirectOwner"'),
    });
    expect(provisions).toHaveLength(0);
  });
  it('does not merge uncovered writes into an update-only AuthzNotReadOnly rule that carries with_check', async () => {
    const result = await run('set_access', {
      table_name: 'orders',
      policies: [
        { $type: 'AuthzEntityMembership', privileges: ['select', 'insert', 'update', 'delete'], data: { entity_field: 'entity_id', entity_type: 'org' } },
        {
          $type: 'AuthzNotReadOnly',
          privileges: ['update'],
          permissive: false,
          data: { entity_field: 'entity_id', entity_type: 'org' },
          with_check: { $type: 'AuthzNotReadOnly', data: { entity_field: 'entity_id', entity_type: 'org' } },
        },
      ],
    });

    expect(result.failure).toBeUndefined();
    expect(provisions).toHaveLength(1);
    const sent = provisions[0].policies as Array<{ $type: string; privileges: string[]; with_check?: unknown }>;
    const withCheckRule = sent.find((p) => p.with_check);
    expect(withCheckRule?.privileges).toEqual(['update']);
  });
  it('refuses with_check referencing a column with the wrong type (e.g. text owner column)', async () => {
    const result = await run('set_access', {
      table_name: 'orders',
      policies: [
        {
          $type: 'AuthzDirectOwner',
          privileges: ['update'],
          data: { entity_field: 'owner_id' },
          with_check: {
            $type: 'AuthzDirectOwner',
            data: { entity_field: 'status' },
          },
        },
      ],
    });

    expect(result.failure).toMatchObject({
      code: 'conflict',
      message: expect.stringContaining('status'),
    });
    expect(provisions).toHaveLength(0);
  });
});

describe('set_column_guard on existing tables and explain_access visibility', () => {
  it('installs a writable_when AuthzColumnSecurity guard with entity_type resolution and exposes it in explain_access', async () => {
    const pre = await constructiveGateDeps().precondition(
      'set_column_guard',
      {
        table_name: 'orders',
        columns: ['approved_by', 'approved_at'],
        rule: 'writable_when',
        authz: {
          AuthzEntityMembership: {
            entity_field: 'entity_id',
            entity_type: 'org',
            is_admin: true,
          },
        },
      },
      cwd,
    );
    expect(pre.kind).toBe('ready');

    const result = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['approved_by', 'approved_at'],
      rule: 'writable_when',
      authz: {
        AuthzEntityMembership: {
          entity_field: 'entity_id',
          entity_type: 'org',
          is_admin: true,
        },
      },
      error_code: 'APPROVAL_FORBIDDEN',
      error_message: 'Only org admins may set approval fields.',
    });

    expect(result.failure).toBeUndefined();
    expect(provisions).toHaveLength(1);
    expect(provisions[0]).toMatchObject({
      tableId: 't1',
      policies: [],
      nodes: [
        {
          $type: 'AuthzColumnSecurity',
          data: {
            columns: ['approved_by', 'approved_at'],
            rule: 'writable_when',
            authz: {
              AuthzEntityMembership: {
                entity_field: 'entity_id',
                membership_type: 2,
                is_admin: true,
              },
            },
            error_code: 'APPROVAL_FORBIDDEN',
            error_message: 'Only org admins may set approval fields.',
          },
        },
      ],
    });

    const explained = await run('explain_access', { table_name: 'orders' });
    expect(explained.failure).toBeUndefined();
    const details = explained.details as { tables: Array<{ columnGuards?: Array<Record<string, unknown>> }> };
    expect(details.tables[0].columnGuards).toHaveLength(1);
    expect(details.tables[0].columnGuards?.[0]).toMatchObject({
      columns: ['approved_by', 'approved_at'],
      rule: 'writable_when',
      events: ['INSERT', 'UPDATE'],
    });
    expect((explained.content[0] as { text: string }).text).toContain('column guard (approved_by, approved_at):');
  });

  it('installs an immutable guard without requiring authz and preserves useRls: false', async () => {
    stored.useRls = false;
    const result = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['owner_id'],
      rule: 'immutable',
    });

    expect(result.failure).toBeUndefined();
    expect(provisions).toHaveLength(1);
    expect(provisions[0].useRls).toBe(false);
    expect(provisions[0].nodes).toEqual([
      { $type: 'AuthzColumnSecurity', data: { columns: ['owner_id'], rule: 'immutable' } },
    ]);
  });

  it('refuses unknown columns with nearest-name suggestion and sends no provision', async () => {
    const result = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['approvd_by'],
      rule: 'immutable',
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('did you mean "approved_by"'),
    });
    expect(provisions).toHaveLength(0);
  });

  it('refuses non-immutable rules missing authz', async () => {
    const result = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['approved_by'],
      rule: 'writable_when',
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('authz'),
    });
    expect(provisions).toHaveLength(0);
  });

  it('refuses set_values without values and transition without allowed', async () => {
    const missingValues = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['status'],
      rule: 'set_values',
      authz: { AuthzAllowAll: {} },
    });
    expect(missingValues.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('values') });

    const missingAllowed = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['status'],
      rule: 'transition',
      authz: { AuthzAllowAll: {} },
    });
    expect(missingAllowed.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('allowed') });
    expect(provisions).toHaveLength(0);
  });

  it('refuses invalid nested authz expression before sending any provision', async () => {
    const result = await run('set_column_guard', {
      table_name: 'orders',
      columns: ['approved_by'],
      rule: 'writable_when',
      authz: {
        AuthzEntityMembership: {
          entity_field: 'entity_id',
          membership_type: 2,
          nonexistent_key: true,
        },
      },
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('nonexistent_key'),
    });
    expect(provisions).toHaveLength(0);
  });
});

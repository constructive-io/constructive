import type { HarnessToolContext } from '@agentic-kit/harness';

jest.mock('../src/context', () => ({
  resolveProjectContext: jest.fn(),
}));

import { resolveProjectContext } from '../src/context';
import { toolSchema } from '../src/tool-schema';
import { createEntityTypeTool, defaultPrefix, deleteEntityTypeTool, listEntityTypesTool } from '../src/tools/entity-types';

const mockResolve = resolveProjectContext as jest.MockedFunction<typeof resolveProjectContext>;

const ROW = {
  id: 'etp-1',
  name: 'organization',
  description: 'orgs',
  prefix: 'org',
  parentEntity: null as string | null,
  isVisible: true,
  outEntityTableName: 'organization',
  outInstalledModules: ['membership'],
};

function builder(result: unknown) {
  return { unwrap: async () => result };
}

function makeModules(memberPrefixes = ['app', 'org']) {
  return {
    entityTypeProvision: {
      findMany: jest.fn().mockReturnValue(
        builder({ entityTypeProvisions: { nodes: [ROW], totalCount: 1 } }),
      ),
      create: jest.fn().mockReturnValue(
        builder({ createEntityTypeProvision: { entityTypeProvision: ROW } }),
      ),
      delete: jest.fn().mockReturnValue(
        builder({ deleteEntityTypeProvision: { entityTypeProvision: ROW } }),
      ),
    },
    // Every database has members of its own users and organizations, with these prefixes.
    membershipsModule: {
      findMany: jest.fn().mockReturnValue(builder({ membershipsModules: { nodes: memberPrefixes.map((prefix) => ({ prefix })) } })),
    },
  };
}

/** The tables the database has, as the api plane lists them. */
function makeApi(tables: string[] = []) {
  const nodes = tables.map((name, i) => ({ id: `t-${i}`, name, schemaId: 's-1', category: 'APP', useRls: true }));
  const none = (key: string) => ({ findMany: jest.fn().mockReturnValue({ execute: async () => ({ ok: true, data: { [key]: { nodes: [] as unknown[] } } as Record<string, { nodes: unknown[] }> }) }) });
  return {
    table: { findMany: jest.fn().mockReturnValue({ execute: async () => ({ ok: true, data: { tables: { nodes } } }) }) },
    field: none('fields'),
    policy: none('policies'),
    tableGrant: none('tableGrants'),
    derive: none('derives'),
  };
}

function useContext(modules: ReturnType<typeof makeModules>, api = makeApi()) {
  mockResolve.mockResolvedValue({
    context: { modules, api, databaseId: 'db-1' },
    reason: '',
  } as never);
}

const ctx: HarnessToolContext = { cwd: '/tmp/project' };

const list = () => listEntityTypesTool.execute({}, ctx);
const create = (params: Record<string, unknown>) => createEntityTypeTool.execute(params as never, ctx);
const remove = (params: Record<string, unknown>) => deleteEntityTypeTool.execute(params as never, ctx);

afterEach(() => jest.clearAllMocks());

describe('defaultPrefix', () => {
  it('snake_cases the name', () => {
    expect(defaultPrefix('Team Space')).toBe('team_space');
    expect(defaultPrefix('  Déjà-Vu!  ')).toBe('d_j_vu');
  });
});

describe('the entity type tools', () => {
  it('returns the resolve failure when there is no project context', async () => {
    mockResolve.mockResolvedValue({
      context: null,
      reason: 'no project',
      failure: { code: 'no-env', message: 'no project' },
    } as never);
    const result = await list();
    expect(result.details).toEqual({ success: false, message: 'no project' });
    expect(result.failure).toEqual({ code: 'no-env', message: 'no project' });
  });

  it('lists entity types scoped to the project database', async () => {
    const modules = makeModules();
    useContext(modules);
    const result = await list();
    expect(modules.entityTypeProvision.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { databaseId: { equalTo: 'db-1' } } }),
    );
    expect(result.details.success).toBe(true);
    expect(result.details.entityTypes).toEqual([
      expect.objectContaining({ id: 'etp-1', name: 'organization', entityTableName: 'organization' }),
    ]);
  });

  it('creates with the database id and a defaulted snake_case prefix', async () => {
    const modules = makeModules();
    useContext(modules);
    const result = await create({ name: 'Team Space', has_profiles: true });
    expect(modules.entityTypeProvision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          databaseId: 'db-1',
          name: 'Team Space',
          prefix: 'team_space',
          hasProfiles: true,
        }),
      }),
    );
    const data = modules.entityTypeProvision.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('description');
    expect(data).not.toHaveProperty('storage');
    expect(data).not.toHaveProperty('parentEntity');
    expect(result.details.success).toBe(true);
    expect(result.details.message).toMatch(/Generate the typed SDK again/);
    expect(result.calls).toEqual([expect.objectContaining({ tool: 'run_codegen', input: {} })]);
  });

  it('advertises a parent scope, not its table name', () => {
    expect(toolSchema(createEntityTypeTool.parameters)).toMatchObject({
      properties: {
        parent_entity: { description: expect.stringMatching(/scope \(prefix\).*not its table name/i) },
      },
    });
  });

  it('creates a nested entity type with the existing parent scope', async () => {
    const modules = makeModules(['app', 'org', 'school']);
    modules.entityTypeProvision.create.mockReturnValue(builder({
      createEntityTypeProvision: {
        entityTypeProvision: { ...ROW, name: 'Classroom', prefix: 'classroom', parentEntity: 'school', outEntityTableName: 'classrooms' },
      },
    }));
    useContext(modules);

    const result = await create({ name: 'Classroom', parent_entity: 'school' });

    expect(modules.entityTypeProvision.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: 'Classroom', parentEntity: 'school' }),
    }));
    expect(result.details.success).toBe(true);
    expect(result.details.entityTypes).toEqual([expect.objectContaining({ parentEntity: 'school', entityTableName: 'classrooms' })]);
  });

  it.each(['schools', 'unknown_scope'])('refuses the unknown parent scope "%s" before making changes', async (parent) => {
    const modules = makeModules(['app', 'org', 'school']);
    useContext(modules);

    const result = await create({ name: 'Classroom', parent_entity: parent });

    expect(modules.entityTypeProvision.create).not.toHaveBeenCalled();
    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining(`"${parent}" is not a parent entity scope`),
      hint: expect.stringContaining('Available scopes: "app", "org" and "school".'),
    });
  });

  it('explains when no parent scopes are available', async () => {
    const modules = makeModules([]);
    useContext(modules);

    const result = await create({ name: 'Classroom', parent_entity: 'school' });

    expect(modules.entityTypeProvision.create).not.toHaveBeenCalled();
    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      hint: 'No parent entity scopes are available in this database.',
    });
  });

  it('deletes by id and says the entity table remains', async () => {
    const modules = makeModules();
    useContext(modules);
    const result = await remove({ entity_type_id: 'etp-1' });
    expect(modules.entityTypeProvision.delete).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'etp-1' } }),
    );
    expect(result.details.message).toMatch(/remains in the API schema/);
  });

  it('refuses a prefix that members of the database have, before any change, though no entity type has it', async () => {
    const modules = makeModules();
    modules.entityTypeProvision.findMany.mockReturnValue(builder({ entityTypeProvisions: { nodes: [], totalCount: 0 } }));
    useContext(modules);
    const result = await create({ name: 'org' });
    expect(modules.entityTypeProvision.create).not.toHaveBeenCalled();
    expect(result.failure).toMatchObject({ code: 'name-taken', message: expect.stringContaining('members with the prefix "org"') });
    expect(result.failure?.hint).toContain('"app" and "org"');
  });

  it('refuses a name whose entity table is a table the database has, before any change', async () => {
    const modules = makeModules();
    useContext(modules, makeApi(['teams']));
    const result = await create({ name: 'team' });
    expect(modules.entityTypeProvision.create).not.toHaveBeenCalled();
    expect(result.failure).toMatchObject({ code: 'name-taken', message: expect.stringContaining('a table named "teams"') });
    expect(result.failure?.calls).toEqual([expect.objectContaining({ tool: 'describe_schema' })]);
  });

  it('says of a name the backend refuses as taken that an entity type or a table may hold it, with both lists', async () => {
    const modules = makeModules();
    modules.entityTypeProvision.create.mockReturnValue({
      unwrap: async () => {
        throw Object.assign(new Error('That value already exists.'), { errors: [{ message: 'That value already exists.', extensions: { code: 'UNIQUE_VIOLATION', class: 'public', httpStatus: 200 } }] });
      },
    });
    useContext(modules);
    const result = await create({ name: 'team' });
    expect(result.failure).toMatchObject({ code: 'name-taken', message: expect.stringContaining('by an entity type or by a table of that name') });
    expect(result.failure?.message).not.toContain('already exists in this database');
    expect(result.failure?.calls?.map((call) => call.tool)).toEqual(['list_entity_types', 'describe_schema']);
  });

  it('surfaces client errors as a failed result', async () => {
    const modules = makeModules();
    modules.entityTypeProvision.create.mockReturnValue({
      unwrap: async () => {
        throw new Error('duplicate prefix');
      },
    });
    useContext(modules);
    const result = await create({ name: 'team' });
    expect(result.details).toEqual({ success: false, message: 'Failed to create entity type "team": duplicate prefix' });
    expect(result.failure?.code).toBe('failed');
  });
});

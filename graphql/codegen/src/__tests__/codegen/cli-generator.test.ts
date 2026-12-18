import {
  generateCli,
  generateCustomCommand,
  generateMultiTargetCli,
  generateTableCommand,
  resolveBuiltinNames,
} from '../../core/codegen/cli';
import type { MultiTargetDocsInput } from '../../core/codegen/cli/docs-generator';
import {
  generateMultiTargetReadme,
  generateMultiTargetSkills,
  generateReadme as generateCliReadme,
  generateSkills as generateCliSkills,
} from '../../core/codegen/cli/docs-generator';
import { resolveDocsConfig } from '../../core/codegen/docs-utils';
import {
  generateHooksReadme,
  generateHooksSkills,
} from '../../core/codegen/hooks-docs-generator';
import {
  generateOrmReadme,
  generateOrmSkills,
} from '../../core/codegen/orm/docs-generator';
import {
  generateRootRootReadme,
  generateTargetReadme,
} from '../../core/codegen/target-docs-generator';
import type {
  FieldType,
  Operation,
  Relations,
  Table,
  TypeRef,
  TypeRegistry,
} from '../../types/schema';

const fieldTypes = {
  uuid: { gqlType: 'UUID', isArray: false } as FieldType,
  string: { gqlType: 'String', isArray: false } as FieldType,
  int: { gqlType: 'Int', isArray: false } as FieldType,
  boolean: { gqlType: 'Boolean', isArray: false } as FieldType,
  datetime: { gqlType: 'Datetime', isArray: false } as FieldType,
};

const emptyRelations: Relations = {
  belongsTo: [],
  hasOne: [],
  hasMany: [],
  manyToMany: [],
};

function createTable(
  partial: Partial<Table> & { name: string },
): Table {
  return {
    name: partial.name,
    fields: partial.fields ?? [],
    relations: partial.relations ?? emptyRelations,
    query: partial.query,
    inflection: partial.inflection,
    constraints: partial.constraints,
  };
}

function createTypeRef(
  kind: TypeRef['kind'],
  name: string | null,
  ofType?: TypeRef,
): TypeRef {
  return { kind, name, ofType };
}

const carTable = createTable({
  name: 'Car',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'make', type: fieldTypes.string },
    { name: 'model', type: fieldTypes.string },
    { name: 'year', type: fieldTypes.int },
    { name: 'isElectric', type: fieldTypes.boolean },
    { name: 'createdAt', type: fieldTypes.datetime },
  ],
  query: {
    all: 'cars',
    one: 'car',
    create: 'createCar',
    update: 'updateCar',
    delete: 'deleteCar',
  },
});

const driverTable = createTable({
  name: 'Driver',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'name', type: fieldTypes.string },
    { name: 'licenseNumber', type: fieldTypes.string },
  ],
  query: {
    all: 'drivers',
    one: 'driver',
    create: 'createDriver',
    update: 'updateDriver',
    delete: 'deleteDriver',
  },
});

const loginMutation: Operation = {
  name: 'login',
  kind: 'mutation',
  args: [
    {
      name: 'email',
      type: createTypeRef(
        'NON_NULL',
        null,
        createTypeRef('SCALAR', 'String'),
      ),
    },
    {
      name: 'password',
      type: createTypeRef(
        'NON_NULL',
        null,
        createTypeRef('SCALAR', 'String'),
      ),
    },
  ],
  returnType: {
    ...createTypeRef('OBJECT', 'LoginPayload'),
    fields: [{ name: 'clientMutationId', type: createTypeRef('SCALAR', 'String') }],
  },
  description: 'Authenticate a user',
};

const currentUserQuery: Operation = {
  name: 'currentUser',
  kind: 'query',
  args: [],
  returnType: {
    ...createTypeRef('OBJECT', 'User'),
    fields: [{ name: 'id', type: createTypeRef('SCALAR', 'UUID') }],
  },
  description: 'Get the currently authenticated user',
};

describe('cli-generator', () => {
  const result = generateCli({
    tables: [carTable, driverTable],
    customOperations: {
      queries: [currentUserQuery],
      mutations: [loginMutation],
    },
    config: {
      cli: { toolName: 'myapp' },
    },
  });

  it('returns correct stats', () => {
    expect(result.stats).toEqual({
      tables: 2,
      customQueries: 1,
      customMutations: 1,
      infraFiles: 4,
      totalFiles: 9,
    });
  });

  it('generates executor.ts', () => {
    const file = result.files.find((f) => f.fileName === 'executor.ts');
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands/context.ts', () => {
    const file = result.files.find(
      (f) => f.fileName === 'commands/context.ts',
    );
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands/auth.ts', () => {
    const file = result.files.find((f) => f.fileName === 'commands/auth.ts');
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands/car.ts', () => {
    const file = result.files.find((f) => f.fileName === 'commands/car.ts');
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands/driver.ts', () => {
    const file = result.files.find(
      (f) => f.fileName === 'commands/driver.ts',
    );
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands/login.ts (custom mutation)', () => {
    const file = result.files.find((f) => f.fileName === 'commands/login.ts');
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands/current-user.ts (custom query)', () => {
    const file = result.files.find(
      (f) => f.fileName === 'commands/current-user.ts',
    );
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates commands.ts (command map)', () => {
    const file = result.files.find((f) => f.fileName === 'commands.ts');
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });


  it('uses ORM methods in table commands', () => {
    const carFile = result.files.find(
      (f) => f.fileName === 'commands/car.ts',
    );
    expect(carFile!.content).toContain('getClient');
    expect(carFile!.content).toContain('.findMany(');
    expect(carFile!.content).toContain('.execute()');
    expect(carFile!.content).toContain('JSON.stringify');
  });

  it('uses ORM methods in custom commands', () => {
    const loginFile = result.files.find(
      (f) => f.fileName === 'commands/login.ts',
    );
    expect(loginFile!.content).toContain('getClient');
    expect(loginFile!.content).toContain('.mutation.');
    expect(loginFile!.content).toContain('.execute()');
  });

  it('uses appstash config-store in executor', () => {
    const executor = result.files.find((f) => f.fileName === 'executor.ts');
    expect(executor!.content).toContain('createConfigStore');
    expect(executor!.content).toContain('"myapp"');
    expect(executor!.content).toContain('createClient');
  });

  it('generates correct file names', () => {
    const fileNames = result.files.map((f) => f.fileName).sort();
    expect(fileNames).toEqual([
      'commands.ts',
      'commands/auth.ts',
      'commands/car.ts',
      'commands/context.ts',
      'commands/current-user.ts',
      'commands/driver.ts',
      'commands/login.ts',
      'executor.ts',
      'utils.ts',
    ]);
  });
});

const allCustomOps: Operation[] = [currentUserQuery, loginMutation];

describe('cli-generator without a create mutation', () => {
  it('neither offers create nor imports Create<Table>Input', () => {
    const fileTable = createTable({
      name: 'File',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        { name: 'filename', type: fieldTypes.string },
      ],
      query: {
        all: 'files',
        one: 'file',
        create: null,
        update: 'updateFile',
        delete: 'deleteFile',
      },
    });
    const { files } = generateCli({
      tables: [fileTable],
      customOperations: { queries: [], mutations: [] },
      config: { cli: { toolName: 'myapp' } },
    });
    const file = files.find((f) => f.fileName === 'commands/file.ts');
    expect(file).toBeDefined();
    expect(file!.content).not.toContain('CreateFileInput');
    expect(file!.content).not.toContain("'create'");
    expect(file!.content).toContain('FilePatch');
  });
});

// A table shaped like the storage `File` type: no create mutation, a computed
// field that takes arguments, and computed fields with and without an object
// return type. None of the computed fields are in the patch type.
const computedFileTable = createTable({
  name: 'Asset',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'filename', type: fieldTypes.string },
    { name: 'search', type: { gqlType: 'FullText', isArray: false } },
    { name: 'searchTsvRank', type: { gqlType: 'Float', isArray: false } },
    { name: 'downloadUrl', type: fieldTypes.string },
    {
      name: 'uploadUrl',
      type: fieldTypes.string,
      args: [{ name: 'width', type: createTypeRef('SCALAR', 'Int'), isRequired: false }],
    },
    { name: 'uploadVersions', type: { gqlType: 'AssetVersion', isArray: true } },
  ],
  query: {
    all: 'assets',
    one: 'asset',
    create: null,
    update: 'updateAsset',
    delete: 'deleteAsset',
  },
});

const computedFileRegistry: TypeRegistry = new Map([
  [
    'AssetPatch',
    {
      kind: 'INPUT_OBJECT',
      name: 'AssetPatch',
      inputFields: [
        { name: 'filename', type: createTypeRef('SCALAR', 'String') },
        { name: 'search', type: createTypeRef('SCALAR', 'FullText') },
      ],
    },
  ],
  [
    'AssetVersion',
    {
      kind: 'OBJECT',
      name: 'AssetVersion',
      fields: [
        { name: 'url', type: createTypeRef('NON_NULL', null, createTypeRef('SCALAR', 'String')) },
        { name: 'width', type: createTypeRef('SCALAR', 'Int') },
      ],
    },
  ],
]);

describe('cli-generator with computed fields', () => {
  const generateAssetCommand = (typeRegistry?: TypeRegistry): string => {
    const { files } = generateCli({
      tables: [computedFileTable],
      customOperations: { queries: [], mutations: [] },
      config: { cli: { toolName: 'myapp' } },
      typeRegistry,
    });
    return files.find((f) => f.fileName === 'commands/asset.ts')!.content;
  };

  it('never selects a field that takes arguments as `field: true`', () => {
    expect(generateAssetCommand(computedFileRegistry)).not.toContain('uploadUrl: true');
    expect(generateAssetCommand()).not.toContain('uploadUrl: true');
  });

  it('leaves computed fields out of the default select', () => {
    const content = generateAssetCommand(computedFileRegistry);
    expect(content).toContain('filename: true');
    expect(content).not.toContain('downloadUrl: true');
    expect(content).not.toContain('uploadVersions: true');
    expect(content).not.toContain('searchTsvRank: true');
  });

  it('derives update fields from the patch type when there is no create input', () => {
    const content = generateAssetCommand(computedFileRegistry);
    expect(content).toContain('filename: cleanedData.filename');
    expect(content).not.toContain('cleanedData.downloadUrl');
    expect(content).not.toContain('cleanedData.uploadUrl');
    expect(content).not.toContain('cleanedData.uploadVersions');
    expect(content).not.toContain("name: 'uploadUrl'");
    expect(content).not.toContain("name: 'uploadVersions'");
    expect(content).not.toContain("name: 'downloadUrl'");
  });

  it('keeps computed fields out of docs examples', () => {
    const docs = [
      generateOrmReadme([computedFileTable], [], computedFileRegistry),
      generateHooksReadme([computedFileTable], [], computedFileRegistry),
      ...generateOrmSkills([computedFileTable], [], 'default', computedFileRegistry),
      ...generateHooksSkills([computedFileTable], [], 'default', computedFileRegistry),
    ].map((f) => f.content);
    for (const content of docs) {
      expect(content).not.toContain('uploadUrl: true');
      expect(content).not.toContain('uploadVersions: true');
      expect(content).not.toContain('uploadUrl: \'');
    }
    expect(docs[0]).toMatch(/`uploadUrl` \| String \| No/);
    expect(docs[0]).toMatch(/`downloadUrl` \| String \| No/);
  });

  it('references the real tsvector rank field in search examples', () => {
    const readme = generateCliReadme(
      [computedFileTable],
      [],
      'myapp',
      computedFileRegistry,
    ).content;
    // `filename` and `searchTsvRank` exist on the table; `title`, `tsvRank`
    // and `searchScore` do not
    expect(readme).toContain('--where.search "search query" --select filename,searchTsvRank');
    expect(readme).toContain('--where.unifiedSearch "search query" --select filename,searchTsvRank');
    expect(readme).toContain('--limit 10 --select id,filename');
    expect(readme).not.toMatch(/--select \S*\b(title|tsvRank|searchScore)\b/);
  });
});

describe('cli docs generator', () => {
  it('generates CLI README', () => {
    const readme = generateCliReadme([carTable, driverTable], allCustomOps, 'myapp');
    expect(readme.fileName).toBe('README.md');
    expect(readme.content).toMatchSnapshot();
  });

  it('generates CLI skill files', () => {
    const skills = generateCliSkills([carTable, driverTable], allCustomOps, 'myapp', 'default');
    expect(skills.length).toBeGreaterThan(0);
    for (const sf of skills) {
      expect(sf.content).toMatchSnapshot();
    }
  });
});

describe('orm docs generator', () => {
  it('generates ORM README', () => {
    const readme = generateOrmReadme([carTable, driverTable], allCustomOps);
    expect(readme.fileName).toBe('README.md');
    expect(readme.content).toMatchSnapshot();
  });

  it('generates ORM skill files', () => {
    const skills = generateOrmSkills([carTable, driverTable], allCustomOps, 'default');
    expect(skills.length).toBeGreaterThan(0);
    for (const sf of skills) {
      expect(sf.content).toMatchSnapshot();
    }
  });
  it('emits valid custom-operation selections for argument fields and object-only payloads', () => {
    const userTable = createTable({
      name: 'User',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        { name: 'username', type: fieldTypes.string },
        {
          name: 'profilePictureUrl',
          type: fieldTypes.string,
          args: [{ name: 'width', type: createTypeRef('SCALAR', 'Int'), isRequired: false }],
        },
      ],
    });
    const registry: TypeRegistry = new Map([
      ['User', {
        kind: 'OBJECT',
        name: 'User',
        fields: [
          { name: 'id', type: createTypeRef('SCALAR', 'UUID') },
          { name: 'username', type: createTypeRef('SCALAR', 'String') },
          { name: 'profilePictureUrl', type: createTypeRef('SCALAR', 'String') },
        ],
      }],
      ['UploadFileBulkPayload', {
        kind: 'OBJECT',
        name: 'UploadFileBulkPayload',
        fields: [{
          name: 'files',
          type: createTypeRef('NON_NULL', null, createTypeRef('LIST', null, createTypeRef('NON_NULL', null, createTypeRef('OBJECT', 'UploadFileBulkFilePayload')))),
        }],
      }],
      ['UploadFileBulkFilePayload', {
        kind: 'OBJECT',
        name: 'UploadFileBulkFilePayload',
        fields: [
          { name: 'fileId', type: createTypeRef('NON_NULL', null, createTypeRef('SCALAR', 'String')) },
          { name: 'key', type: createTypeRef('NON_NULL', null, createTypeRef('SCALAR', 'String')) },
        ],
      }],
    ]);
    const profileQuery: Operation = {
      name: 'profile',
      kind: 'query',
      args: [],
      returnType: createTypeRef('OBJECT', 'User'),
      description: 'Get a user profile',
    };
    const uploadFilesMutation: Operation = {
      name: 'uploadFiles',
      kind: 'mutation',
      args: [],
      returnType: createTypeRef('OBJECT', 'UploadFileBulkPayload'),
      description: 'Upload files',
    };
    const orm = generateOrmSkills([userTable], [profileQuery, uploadFilesMutation], 'default', registry);
    const profileOrm = orm.find((file) => file.fileName.endsWith('/profile.md'))!.content;
    expect(profileOrm).toContain('{ select: { id: true, username: true } }');
    expect(profileOrm).not.toContain('profilePictureUrl');
    const uploadOrm = orm.find((file) => file.fileName.endsWith('/upload-files.md'))!.content;
    expect(uploadOrm).toContain('files: { select: { fileId: true, key: true } }');

    const hooks = generateHooksSkills([userTable], [profileQuery, uploadFilesMutation], 'default', registry);
    const profileHooks = hooks.find((file) => file.fileName.endsWith('/profile.md'))!.content;
    expect(profileHooks).toContain('selection: { fields: { id: true, username: true } }');
    expect(profileHooks).not.toContain('profilePictureUrl');
    const uploadHooks = hooks.find((file) => file.fileName.endsWith('/upload-files.md'))!.content;
    expect(uploadHooks).toContain('files: { select: { fileId: true, key: true } }');
  });
});

describe('hooks docs generator', () => {
  it('generates hooks README', () => {
    const readme = generateHooksReadme([carTable, driverTable], allCustomOps);
    expect(readme.fileName).toBe('README.md');
    expect(readme.content).toMatchSnapshot();
  });

  it('generates hooks skill files', () => {
    const skills = generateHooksSkills([carTable, driverTable], allCustomOps, 'default');
    expect(skills.length).toBeGreaterThan(0);
    for (const sf of skills) {
      expect(sf.content).toMatchSnapshot();
    }
  });
});

describe('target docs generator', () => {
  it('generates per-target README', () => {
    const readme = generateTargetReadme({
      hasOrm: true,
      hasHooks: true,
      hasCli: true,
      tableCount: 2,
      customQueryCount: 1,
      customMutationCount: 1,
      config: {
        endpoint: 'http://api-abc.localhost/graphql',
        cli: { toolName: 'myapp' },
      },
    });
    expect(readme.fileName).toBe('README.md');
    expect(readme.content).not.toContain('http://api-abc.localhost/graphql');
    expect(readme.content).toContain('active context');
    expect(readme.content).toMatchSnapshot();
  });

  it('generates root-root README for multi-target', () => {
    const readme = generateRootRootReadme([
      { name: 'auth', output: './generated/auth', generators: ['ORM'], endpoint: 'http://api-auth.localhost/graphql' },
      { name: 'app', output: './generated/app', generators: ['ORM', 'React Query', 'CLI'], endpoint: 'http://api-app.localhost/graphql' },
    ]);
    expect(readme.fileName).toBe('README.md');
    expect(readme.content).not.toContain('localhost');
    expect(readme.content).toContain('active context');
    expect(readme.content).toMatchSnapshot();
  });
});

describe('resolveDocsConfig', () => {
  it('defaults to readme + agents', () => {
    const config = resolveDocsConfig(undefined);
    expect(config).toEqual({ readme: true, agents: true, skills: false });
  });

  it('docs: true enables all', () => {
    const config = resolveDocsConfig(true);
    expect(config).toEqual({ readme: true, agents: true, skills: true });
  });

  it('docs: false disables all', () => {
    const config = resolveDocsConfig(false);
    expect(config).toEqual({ readme: false, agents: false, skills: false });
  });

  it('partial config fills defaults', () => {
    const config = resolveDocsConfig({ skills: true });
    expect(config).toEqual({ readme: true, agents: true, skills: true });
  });
});

describe('resolveBuiltinNames', () => {
  it('uses defaults when no collisions', () => {
    expect(resolveBuiltinNames(['app', 'members'])).toEqual({
      auth: 'auth',
      context: 'context',
      config: 'config',
    });
  });

  it('renames auth to credentials on collision', () => {
    expect(resolveBuiltinNames(['auth', 'members', 'app'])).toEqual({
      auth: 'credentials',
      context: 'context',
      config: 'config',
    });
  });

  it('renames context to env on collision', () => {
    expect(resolveBuiltinNames(['context', 'app'])).toEqual({
      auth: 'auth',
      context: 'env',
      config: 'config',
    });
  });

  it('renames both on collision', () => {
    expect(resolveBuiltinNames(['auth', 'context', 'app'])).toEqual({
      auth: 'credentials',
      context: 'env',
      config: 'config',
    });
  });

  it('respects user overrides even with collisions', () => {
    expect(
      resolveBuiltinNames(['auth', 'app'], { auth: 'auth' }),
    ).toEqual({
      auth: 'auth',
      context: 'context',
      config: 'config',
    });
  });

  it('uses user override names', () => {
    expect(
      resolveBuiltinNames(['app'], { auth: 'creds', context: 'profile' }),
    ).toEqual({
      auth: 'creds',
      context: 'profile',
      config: 'config',
    });
  });

  it('renames config to vars on collision', () => {
    expect(resolveBuiltinNames(['config', 'app'])).toEqual({
      auth: 'auth',
      context: 'context',
      config: 'vars',
    });
  });

  it('renames all three on collision', () => {
    expect(resolveBuiltinNames(['auth', 'context', 'config', 'app'])).toEqual({
      auth: 'credentials',
      context: 'env',
      config: 'vars',
    });
  });

  it('respects user config override even with collision', () => {
    expect(
      resolveBuiltinNames(['config', 'app'], { config: 'config' }),
    ).toEqual({
      auth: 'auth',
      context: 'context',
      config: 'config',
    });
  });
});

const userTable = createTable({
  name: 'User',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'email', type: fieldTypes.string },
    { name: 'name', type: fieldTypes.string },
  ],
  query: {
    all: 'users',
    one: 'user',
    create: 'createUser',
    update: 'updateUser',
    delete: 'deleteUser',
  },
});

const memberTable = createTable({
  name: 'Member',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'role', type: fieldTypes.string },
  ],
  query: {
    all: 'members',
    one: 'member',
    create: 'createMember',
    update: 'updateMember',
    delete: 'deleteMember',
  },
});

describe('multi-target cli generator', () => {
  const multiResult = generateMultiTargetCli({
    toolName: 'myapp',
    targets: [
      {
        name: 'auth',
        endpoint: 'http://auth.localhost/graphql',
        ormImportPath: '../../generated/auth/orm',
        tables: [userTable],
        customOperations: {
          queries: [currentUserQuery],
          mutations: [loginMutation],
        },
        isAuthTarget: true,
      },
      {
        name: 'members',
        endpoint: 'http://members.localhost/graphql',
        ormImportPath: '../../generated/members/orm',
        tables: [memberTable],
        customOperations: {
          queries: [],
          mutations: [],
        },
      },
      {
        name: 'app',
        endpoint: 'http://app.localhost/graphql',
        ormImportPath: '../../generated/app/orm',
        tables: [carTable],
        customOperations: {
          queries: [],
          mutations: [],
        },
      },
    ],
  });

  it('returns correct stats', () => {
    expect(multiResult.stats).toEqual({
      tables: 3,
      customQueries: 1,
      customMutations: 1,
      infraFiles: 6,
      totalFiles: 12,
    });
  });

  it('auto-renames auth infra to credentials on collision', () => {
    const fileNames = multiResult.files.map((f) => f.fileName).sort();
    expect(fileNames).toContain('commands/credentials.ts');
    expect(fileNames).not.toContain('commands/auth.ts');
  });

  it('generates correct file names with target prefixes', () => {
    const fileNames = multiResult.files.map((f) => f.fileName).sort();
    expect(fileNames).toEqual([
      'commands.ts',
      'commands/app/car.ts',
      'commands/auth/current-user.ts',
      'commands/auth/login.ts',
      'commands/auth/user.ts',
      'commands/config.ts',
      'commands/context.ts',
      'commands/credentials.ts',
      'commands/members/member.ts',
      'executor.ts',
      'helpers.ts',
      'utils.ts',
    ]);
  });

  it('generates multi-target executor', () => {
    const file = multiResult.files.find((f) => f.fileName === 'executor.ts');
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates multi-target context command', () => {
    const file = multiResult.files.find(
      (f) => f.fileName === 'commands/context.ts',
    );
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates credentials command (renamed from auth)', () => {
    const file = multiResult.files.find(
      (f) => f.fileName === 'commands/credentials.ts',
    );
    expect(file).toBeDefined();
    expect(file!.content).toMatchSnapshot();
  });

  it('generates target-prefixed table commands', () => {
    const userFile = multiResult.files.find(
      (f) => f.fileName === 'commands/auth/user.ts',
    );
    expect(userFile).toBeDefined();
    expect(userFile!.content).toMatchSnapshot();

    const memberFile = multiResult.files.find(
      (f) => f.fileName === 'commands/members/member.ts',
    );
    expect(memberFile).toBeDefined();
    expect(memberFile!.content).toMatchSnapshot();

    const carFile = multiResult.files.find(
      (f) => f.fileName === 'commands/app/car.ts',
    );
    expect(carFile).toBeDefined();
    expect(carFile!.content).toMatchSnapshot();
  });

  it('generates target-prefixed custom commands with save-token', () => {
    const loginFile = multiResult.files.find(
      (f) => f.fileName === 'commands/auth/login.ts',
    );
    expect(loginFile).toBeDefined();
    expect(loginFile!.content).toContain('saveToken');
    expect(loginFile!.content).toMatchSnapshot();
  });

  it('generates multi-target command map', () => {
    const file = multiResult.files.find((f) => f.fileName === 'commands.ts');
    expect(file).toBeDefined();
    expect(file!.content).toContain('auth:user');
    expect(file!.content).toContain('auth:login');
    expect(file!.content).toContain('members:member');
    expect(file!.content).toContain('app:car');
    expect(file!.content).toContain('credentials');
    expect(file!.content).toContain('context');
    expect(file!.content).toContain('config');
    expect(file!.content).toMatchSnapshot();
  });

  it('generates config command', () => {
    const file = multiResult.files.find(
      (f) => f.fileName === 'commands/config.ts',
    );
    expect(file).toBeDefined();
    expect(file!.content).toContain('getStore');
    expect(file!.content).toContain('getVar');
    expect(file!.content).toContain('setVar');
    expect(file!.content).toContain('deleteVar');
    expect(file!.content).toContain('listVars');
    expect(file!.content).toMatchSnapshot();
  });

  it('generates helpers.ts with typed client factories', () => {
    const file = multiResult.files.find((f) => f.fileName === 'helpers.ts');
    expect(file).toBeDefined();
    expect(file!.content).toContain('createConfigStore');
    expect(file!.content).toContain('getClientConfig');
    expect(file!.content).toContain('createAuthClient');
    expect(file!.content).toContain('createMembersClient');
    expect(file!.content).toContain('createAppClient');
    expect(file!.content).toContain('ClientConfig');
    expect(file!.content).toMatchSnapshot();
  });

  it('uses correct executor import path in target commands', () => {
    const userFile = multiResult.files.find(
      (f) => f.fileName === 'commands/auth/user.ts',
    );
    expect(userFile!.content).toContain('../../executor');
  });
});

describe('multi-target cli docs', () => {
  const docsInput: MultiTargetDocsInput = {
    toolName: 'myapp',
    builtinNames: { auth: 'credentials', context: 'context', config: 'config' },
    targets: [
      {
        name: 'auth',
        endpoint: 'http://api-auth.localhost/graphql',
        tables: [userTable],
        customOperations: [currentUserQuery, loginMutation],
        isAuthTarget: true,
      },
      {
        name: 'members',
        tables: [memberTable],
        customOperations: [],
      },
      {
        name: 'app',
        tables: [carTable],
        customOperations: [],
      },
    ],
  };

  it('generates multi-target README', () => {
    const readme = generateMultiTargetReadme(docsInput);
    expect(readme.fileName).toBe('README.md');
    expect(readme.content).toContain('myapp');
    expect(readme.content).toContain('auth:user');
    expect(readme.content).toContain('members:member');
    expect(readme.content).toContain('app:car');
    expect(readme.content).toContain('credentials');
    expect(readme.content).toContain('context');
    expect(readme.content).not.toContain('localhost');
    expect(readme.content).toContain('baked in from the codegen config');
    expect(readme.content).toMatchSnapshot();
  });

  it('generates multi-target skills', () => {
    const skills = generateMultiTargetSkills(docsInput);
    expect(skills.length).toBeGreaterThan(0);
    const fileNames = skills.map((s) => s.fileName);
    expect(fileNames.some((n) => n.startsWith('cli-auth/'))).toBe(true);
    expect(fileNames.some((n) => n.startsWith('cli-members/'))).toBe(true);
    expect(fileNames.some((n) => n.startsWith('cli-app/'))).toBe(true);
    expect(fileNames.some((n) => n.startsWith('cli-common/'))).toBe(true);
    expect(skills).toMatchSnapshot();
  });

  it('handles collision-renamed infra in docs', () => {
    const collisionInput: MultiTargetDocsInput = {
      toolName: 'myapp',
      builtinNames: { auth: 'credentials', context: 'env', config: 'config' },
      targets: docsInput.targets,
    };
    const readme = generateMultiTargetReadme(collisionInput);
    expect(readme.content).toContain('credentials');
    expect(readme.content).toContain('env');
  });
});

describe('multi-target cli with custom builtinNames', () => {
  const result = generateMultiTargetCli({
    toolName: 'myapp',
    builtinNames: { auth: 'creds', context: 'profile' },
    targets: [
      {
        name: 'auth',
        endpoint: 'http://auth.localhost/graphql',
        ormImportPath: '../../generated/auth/orm',
        tables: [userTable],
        customOperations: { queries: [], mutations: [] },
      },
      {
        name: 'app',
        endpoint: 'http://app.localhost/graphql',
        ormImportPath: '../../generated/app/orm',
        tables: [carTable],
        customOperations: { queries: [], mutations: [] },
      },
    ],
  });

  it('uses custom builtinNames from config', () => {
    const fileNames = result.files.map((f) => f.fileName).sort();
    expect(fileNames).toContain('commands/creds.ts');
    expect(fileNames).toContain('commands/profile.ts');
    expect(fileNames).not.toContain('commands/auth.ts');
    expect(fileNames).not.toContain('commands/context.ts');
  });
});

describe('cli stashName', () => {
  it('omits stashName from the store call when not configured', () => {
    const single = generateCli({
      tables: [carTable],
      customOperations: { queries: [], mutations: [] },
      config: { cli: { toolName: 'myapp' } },
    });
    const executor = single.files.find((f) => f.fileName === 'executor.ts');
    expect(executor!.content).toContain('createConfigStore("myapp")');
  });

  it('passes stashName to the store while keeping toolName', () => {
    const single = generateCli({
      tables: [carTable],
      customOperations: { queries: [], mutations: [] },
      config: { cli: { toolName: 'myapp', stashName: 'shared' } },
    });
    const executor = single.files.find((f) => f.fileName === 'executor.ts');
    expect(executor!.content).toContain('createConfigStore("myapp", {');
    expect(executor!.content).toContain('stashName: "shared"');
  });

  it('passes stashName to multi-target executor and helpers', () => {
    const multi = generateMultiTargetCli({
      toolName: 'myapp',
      stashName: 'shared',
      targets: [
        {
          name: 'app',
          endpoint: 'http://app.localhost/graphql',
          ormImportPath: '../../generated/app/orm',
          tables: [carTable],
          customOperations: { queries: [], mutations: [] },
        },
      ],
    });
    for (const fileName of ['executor.ts', 'helpers.ts']) {
      const file = multi.files.find((f) => f.fileName === fileName);
      expect(file!.content).toContain('stashName: "shared"');
    }
  });
});

describe('cli-generator argument coercion and failures', () => {
  const grantOp: Operation = {
    name: 'grantCredits',
    kind: 'mutation',
    args: [
      {
        name: 'input',
        type: createTypeRef('NON_NULL', null, createTypeRef('INPUT_OBJECT', 'GrantCreditsInput')),
      },
    ],
    returnType: createTypeRef('OBJECT', 'GrantCreditsPayload'),
  };
  const typeRegistry: TypeRegistry = new Map([
    [
      'GrantCreditsInput',
      {
        kind: 'INPUT_OBJECT',
        name: 'GrantCreditsInput',
        inputFields: [
          { name: 'amount', type: createTypeRef('SCALAR', 'BigInt') },
          { name: 'metadata', type: createTypeRef('SCALAR', 'JSON') },
          { name: 'reason', type: createTypeRef('SCALAR', 'String') },
          {
            name: 'tags',
            type: createTypeRef('LIST', null, createTypeRef('SCALAR', 'JSON')),
          },
        ],
      },
    ],
  ]);
  const file = generateCustomCommand(grantOp, { typeRegistry });

  it('coerces JSON and BigInt input fields of a custom operation by type', () => {
    expect(file.content).toContain('coerceNestedAnswers(parsedAnswers, {');
    expect(file.content).toMatch(/"input\.amount": "bigint"/);
    expect(file.content).toMatch(/"input\.metadata": "json"/);
    expect(file.content).not.toContain('input.reason');
    expect(file.content).not.toContain('input.tags');
    expect(file.content).toContain('coercedAnswers as unknown as GrantCreditsVariables');
  });

  it('fails the command when the API rejects it', () => {
    expect(file.content).toContain('.execute().then(ensureOk)');
    const table = generateTableCommand(carTable);
    const executes = table.content.match(/\.execute\(\)/g) ?? [];
    const guarded = table.content.match(/\.execute\(\)\.then\(ensureOk\)/g) ?? [];
    expect(executes.length).toBeGreaterThan(0);
    expect(guarded.length).toBe(executes.length);
  });
});

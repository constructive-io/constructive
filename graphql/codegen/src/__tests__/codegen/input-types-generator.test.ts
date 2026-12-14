/**
 * Comprehensive tests for input-types-generator.ts
 *
 * Uses snapshot testing to validate generated TypeScript output.
 * These snapshots capture the current string-based output and will be
 * used to validate the AST-based migration produces equivalent results.
 */
// Jest globals - no import needed
import {
  collectCrudNestedInputTypes,
  collectInputTypeNames,
  collectPayloadTypeNames,
  generateInputTypesFile,
} from '../../core/codegen/orm/input-types-generator';
import type {
  Argument,
  FieldType,
  Relations,
  ResolvedType,
  Table,
  TypeRef,
  TypeRegistry,
} from '../../types/schema';

// ============================================================================
// Test Fixtures - Field Types
// ============================================================================

const fieldTypes = {
  uuid: { gqlType: 'UUID', isArray: false } as FieldType,
  string: { gqlType: 'String', isArray: false } as FieldType,
  int: { gqlType: 'Int', isArray: false } as FieldType,
  float: { gqlType: 'Float', isArray: false } as FieldType,
  boolean: { gqlType: 'Boolean', isArray: false } as FieldType,
  datetime: { gqlType: 'Datetime', isArray: false } as FieldType,
  date: { gqlType: 'Date', isArray: false } as FieldType,
  json: { gqlType: 'JSON', isArray: false } as FieldType,
  bigint: { gqlType: 'BigInt', isArray: false } as FieldType,
  stringArray: { gqlType: 'String', isArray: true } as FieldType,
  intArray: { gqlType: 'Int', isArray: true } as FieldType,
};

// ============================================================================
// Test Fixtures - Helper Functions
// ============================================================================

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

function createTypeRegistry(types: Record<string, ResolvedType>): TypeRegistry {
  return new Map(Object.entries(types));
}

function createTypeRef(
  kind: TypeRef['kind'],
  name: string | null,
  ofType?: TypeRef,
): TypeRef {
  return { kind, name, ofType };
}

function createNonNull(inner: TypeRef): TypeRef {
  return { kind: 'NON_NULL', name: null, ofType: inner };
}

function createList(inner: TypeRef): TypeRef {
  return { kind: 'LIST', name: null, ofType: inner };
}

// ============================================================================
// Test Fixtures - Sample Tables
// ============================================================================

/**
 * Simple User table with basic scalar fields
 */
const userTable = createTable({
  name: 'User',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'email', type: fieldTypes.string },
    { name: 'name', type: fieldTypes.string },
    { name: 'age', type: fieldTypes.int },
    { name: 'isActive', type: fieldTypes.boolean },
    { name: 'createdAt', type: fieldTypes.datetime },
    { name: 'metadata', type: fieldTypes.json },
  ],
  query: {
    all: 'users',
    one: 'user',
    create: 'createUser',
    update: 'updateUser',
    delete: 'deleteUser',
  },
});

/**
 * Post table with belongsTo relation to User
 */
const postTable = createTable({
  name: 'Post',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'title', type: fieldTypes.string },
    { name: 'content', type: fieldTypes.string },
    { name: 'authorId', type: fieldTypes.uuid },
    { name: 'publishedAt', type: fieldTypes.datetime },
    { name: 'tags', type: fieldTypes.stringArray },
  ],
  relations: {
    belongsTo: [
      {
        fieldName: 'author',
        isUnique: false,
        referencesTable: 'User',
        type: null,
        keys: [{ name: 'authorId', type: fieldTypes.uuid }],
      },
    ],
    hasOne: [],
    hasMany: [
      {
        fieldName: 'comments',
        isUnique: false,
        referencedByTable: 'Comment',
        type: null,
        keys: [],
      },
    ],
    manyToMany: [],
  },
  query: {
    all: 'posts',
    one: 'post',
    create: 'createPost',
    update: 'updatePost',
    delete: 'deletePost',
  },
});

/**
 * Comment table with relations
 */
const commentTable = createTable({
  name: 'Comment',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'body', type: fieldTypes.string },
    { name: 'postId', type: fieldTypes.uuid },
    { name: 'authorId', type: fieldTypes.uuid },
    { name: 'createdAt', type: fieldTypes.datetime },
  ],
  relations: {
    belongsTo: [
      {
        fieldName: 'post',
        isUnique: false,
        referencesTable: 'Post',
        type: null,
        keys: [],
      },
      {
        fieldName: 'author',
        isUnique: false,
        referencesTable: 'User',
        type: null,
        keys: [],
      },
    ],
    hasOne: [],
    hasMany: [],
    manyToMany: [],
  },
  query: {
    all: 'comments',
    one: 'comment',
    create: 'createComment',
    update: 'updateComment',
    delete: 'deleteComment',
  },
});

/**
 * User table with hasMany to posts (update to include relation)
 */
const userTableWithRelations = createTable({
  ...userTable,
  relations: {
    belongsTo: [],
    hasOne: [],
    hasMany: [
      {
        fieldName: 'posts',
        isUnique: false,
        referencedByTable: 'Post',
        type: null,
        keys: [],
      },
      {
        fieldName: 'comments',
        isUnique: false,
        referencedByTable: 'Comment',
        type: null,
        keys: [],
      },
    ],
    manyToMany: [],
  },
});

/**
 * Category table with manyToMany relation
 */
const categoryTable = createTable({
  name: 'Category',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'name', type: fieldTypes.string },
    { name: 'slug', type: fieldTypes.string },
  ],
  relations: {
    belongsTo: [],
    hasOne: [],
    hasMany: [],
    manyToMany: [
      {
        fieldName: 'posts',
        rightTable: 'Post',
        junctionTable: 'PostCategory',
        type: null,
      },
    ],
  },
  query: {
    all: 'categories',
    one: 'category',
    create: 'createCategory',
    update: 'updateCategory',
    delete: 'deleteCategory',
  },
});

/**
 * Profile table with hasOne relation
 */
const profileTable = createTable({
  name: 'Profile',
  fields: [
    { name: 'id', type: fieldTypes.uuid },
    { name: 'bio', type: fieldTypes.string },
    { name: 'userId', type: fieldTypes.uuid },
    { name: 'avatarUrl', type: fieldTypes.string },
  ],
  relations: {
    belongsTo: [
      {
        fieldName: 'user',
        isUnique: true,
        referencesTable: 'User',
        type: null,
        keys: [],
      },
    ],
    hasOne: [],
    hasMany: [],
    manyToMany: [],
  },
  query: {
    all: 'profiles',
    one: 'profile',
    create: 'createProfile',
    update: 'updateProfile',
    delete: 'deleteProfile',
  },
});

// User with hasOne to profile
const userTableWithProfile = createTable({
  ...userTable,
  relations: {
    belongsTo: [],
    hasOne: [
      {
        fieldName: 'profile',
        isUnique: true,
        referencedByTable: 'Profile',
        type: null,
        keys: [],
      },
    ],
    hasMany: [
      {
        fieldName: 'posts',
        isUnique: false,
        referencedByTable: 'Post',
        type: null,
        keys: [],
      },
    ],
    manyToMany: [],
  },
});

// ============================================================================
// Test Fixtures - Sample TypeRegistry (for custom operations)
// ============================================================================

const sampleTypeRegistry = createTypeRegistry({
  LoginInput: {
    kind: 'INPUT_OBJECT',
    name: 'LoginInput',
    inputFields: [
      { name: 'email', type: createNonNull(createTypeRef('SCALAR', 'String')) },
      {
        name: 'password',
        type: createNonNull(createTypeRef('SCALAR', 'String')),
      },
      { name: 'rememberMe', type: createTypeRef('SCALAR', 'Boolean') },
    ],
  },
  RegisterInput: {
    kind: 'INPUT_OBJECT',
    name: 'RegisterInput',
    inputFields: [
      { name: 'email', type: createNonNull(createTypeRef('SCALAR', 'String')) },
      {
        name: 'password',
        type: createNonNull(createTypeRef('SCALAR', 'String')),
      },
      { name: 'name', type: createTypeRef('SCALAR', 'String') },
    ],
  },
  UserRole: {
    kind: 'ENUM',
    name: 'UserRole',
    enumValues: ['ADMIN', 'USER', 'GUEST'],
  },
  LoginPayload: {
    kind: 'OBJECT',
    name: 'LoginPayload',
    fields: [
      { name: 'token', type: createTypeRef('SCALAR', 'String') },
      { name: 'user', type: createTypeRef('OBJECT', 'User') },
      { name: 'expiresAt', type: createTypeRef('SCALAR', 'Datetime') },
    ],
  },
});

// ============================================================================
// Tests - Full File Generation
// ============================================================================

describe('generateInputTypesFile', () => {
  it('generates complete types file for single table', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);
    expect(result.content).toMatchSnapshot();
  });

  it('generates complete types file for multiple tables with relations', () => {
    const tables = [userTableWithRelations, postTable, commentTable];
    const result = generateInputTypesFile(new Map(), new Set(), tables);
    expect(result.content).toMatchSnapshot();
  });

  it('generates types with hasOne relations', () => {
    const tables = [userTableWithProfile, profileTable];
    const result = generateInputTypesFile(new Map(), new Set(), tables);
    expect(result.content).toMatchSnapshot();
  });

  it('generates types with manyToMany relations', () => {
    const tables = [postTable, categoryTable];
    const result = generateInputTypesFile(new Map(), new Set(), tables);
    expect(result.content).toMatchSnapshot();
  });

  it('generates custom input types from TypeRegistry', () => {
    const usedInputTypes = new Set(['LoginInput', 'RegisterInput', 'UserRole']);
    const result = generateInputTypesFile(sampleTypeRegistry, usedInputTypes, [
      userTable,
    ]);
    expect(result.content).toMatchSnapshot();
  });

  it('generates payload types for custom operations', () => {
    const usedInputTypes = new Set(['LoginInput']);
    const usedPayloadTypes = new Set(['LoginPayload']);
    const result = generateInputTypesFile(
      sampleTypeRegistry,
      usedInputTypes,
      [userTable],
      usedPayloadTypes,
    );
    expect(result.content).toMatchSnapshot();
  });

  it('generates no create input for a table whose schema exposes no create mutation', () => {
    const fileTable = { ...userTable, name: 'File', query: { ...userTable.query, create: null as string | null } };
    const result = generateInputTypesFile(new Map(), new Set(), [fileTable]);
    expect(result.content).not.toContain('CreateFileInput');
    expect(result.content).toContain('UpdateFileInput');
  });

  it('generates a custom mutation\'s Create<Table>Input from the schema when the table has no create mutation', () => {
    const principalTable = { ...userTable, name: 'Principal', query: { ...userTable.query, create: null as string | null } };
    const registry = new Map(sampleTypeRegistry);
    registry.set('CreatePrincipalInput', {
      kind: 'INPUT_OBJECT',
      name: 'CreatePrincipalInput',
      inputFields: [{ name: 'name', type: createNonNull(createTypeRef('SCALAR', 'String')) }],
    });
    const result = generateInputTypesFile(registry, new Set(['CreatePrincipalInput']), [principalTable]);
    expect(result.content).toMatch(/export interface CreatePrincipalInput \{\s*name: string;\s*\}/);
  });

  it('handles empty tables array', () => {
    const result = generateInputTypesFile(new Map(), new Set());
    expect(result.content).toMatchSnapshot();
  });
});

// ============================================================================
// Tests - Scalar Filter Types
// ============================================================================

describe('scalar filter types', () => {
  it('includes all standard scalar filter interfaces', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    // String filters
    expect(result.content).toContain('export interface StringFilter {');
    expect(result.content).toContain('equalTo?: string;');
    expect(result.content).toContain('includes?: string;');
    expect(result.content).toContain('likeInsensitive?: string;');

    // Int filters
    expect(result.content).toContain('export interface IntFilter {');
    expect(result.content).toContain('lessThan?: number;');
    expect(result.content).toContain('greaterThanOrEqualTo?: number;');

    // UUID filters
    expect(result.content).toContain('export interface UUIDFilter {');

    // Datetime filters
    expect(result.content).toContain('export interface DatetimeFilter {');

    // JSON filters
    expect(result.content).toContain('export interface JSONFilter {');
    expect(result.content).toContain('containsKey?: string;');
    expect(result.content).toContain('containsAllKeys?: string[];');

    // Boolean filters
    expect(result.content).toContain('export interface BooleanFilter {');

    // BigInt filters
    expect(result.content).toContain('export interface BigIntFilter {');

    // Float filters
    expect(result.content).toContain('export interface FloatFilter {');
  });

  it('includes VectorFilter for pgvector embedding fields', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    // VectorFilter should be generated as a scalar filter type
    expect(result.content).toContain('export interface VectorFilter {');
    expect(result.content).toContain('isNull?: boolean;');
    expect(result.content).toContain('equalTo?: number[];');
    expect(result.content).toContain('notEqualTo?: number[];');
    expect(result.content).toContain('distinctFrom?: number[];');
    expect(result.content).toContain('notDistinctFrom?: number[];');
  });
});

// ============================================================================
// Tests - Entity Types
// ============================================================================

describe('entity types', () => {
  it('generates entity interface with correct field types', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export interface User {');
    expect(result.content).toContain('id: string;'); // UUID -> string
    expect(result.content).toContain('email?: string | null;');
    expect(result.content).toContain('age?: number | null;');
    expect(result.content).toContain('isActive?: boolean | null;');
    expect(result.content).toContain(
      'metadata?: Record<string, unknown> | null;',
    );
  });

  it('generates entity relations interface', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [
      userTableWithRelations,
      postTable,
    ]);

    expect(result.content).toContain('export interface UserRelations {');
    expect(result.content).toContain('posts?: ConnectionResult<PostWithRelations>;');
  });

  it('generates WithRelations type alias', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [
      userTableWithRelations,
    ]);

    expect(result.content).toContain(
      'export type UserWithRelations = User & UserRelations;',
    );
  });
});

// ============================================================================
// Tests - Select Types
// ============================================================================

describe('entity select types', () => {
  it('generates select type with scalar fields', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export type UserSelect = {');
    expect(result.content).toContain('id?: boolean;');
    expect(result.content).toContain('email?: boolean;');
    expect(result.content).toContain('name?: boolean;');
  });

  it('generates select type with belongsTo relation options', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [
      postTable,
      userTable,
    ]);

    expect(result.content).toContain('export type PostSelect = {');
    // Babel generates multi-line format for object types
    expect(result.content).toContain('author?: {');
    expect(result.content).toContain('select: UserSelect;');
  });

  it('generates select type with hasMany relation options', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [
      userTableWithRelations,
      postTable,
    ]);

    expect(result.content).toContain('posts?: {');
    expect(result.content).toContain('select: PostSelect;');
    expect(result.content).toContain('first?: number;');
    expect(result.content).toContain('where?: PostFilter;');
    expect(result.content).toContain('orderBy?: PostsOrderBy[];');
  });

  it('generates select type with manyToMany relation options', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [
      categoryTable,
      postTable,
    ]);

    expect(result.content).toContain('export type CategorySelect = {');
    expect(result.content).toContain('posts?: {');
    expect(result.content).toContain('select: PostSelect;');
  });
});

// ============================================================================
// Tests - Table Filter Types
// ============================================================================

describe('table filter types', () => {
  it('generates filter type for table', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export interface UserFilter {');
    expect(result.content).toContain('id?: UUIDFilter;');
    expect(result.content).toContain('email?: StringFilter;');
    expect(result.content).toContain('age?: IntFilter;');
    expect(result.content).toContain('isActive?: BooleanFilter;');
    expect(result.content).toContain('createdAt?: DatetimeFilter;');
    expect(result.content).toContain('metadata?: JSONFilter;');

    // Logical operators
    expect(result.content).toContain('and?: UserFilter[];');
    expect(result.content).toContain('or?: UserFilter[];');
    expect(result.content).toContain('not?: UserFilter;');
  });
});

// ============================================================================
// Tests - OrderBy Types
// ============================================================================

describe('orderBy types', () => {
  it('generates orderBy type for table', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export type UsersOrderBy =');
    // Babel generates double quotes for string literals
    expect(result.content).toContain('"PRIMARY_KEY_ASC"');
    expect(result.content).toContain('"PRIMARY_KEY_DESC"');
    expect(result.content).toContain('"NATURAL"');
    expect(result.content).toContain('"ID_ASC"');
    expect(result.content).toContain('"ID_DESC"');
    expect(result.content).toContain('"EMAIL_ASC"');
    expect(result.content).toContain('"NAME_DESC"');
  });
});

// ============================================================================
// Tests - CRUD Input Types
// ============================================================================

describe('CRUD input types', () => {
  it('generates create input type', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export interface CreateUserInput {');
    expect(result.content).toContain('clientMutationId?: string;');
    expect(result.content).toContain('user: {');
    expect(result.content).toContain('email?: string;');
    expect(result.content).toContain('name?: string;');
    // Should not include auto-generated fields
    expect(result.content).not.toMatch(/user:\s*\{[^}]*\bid\b/);
  });

  it('generates update input type with patch', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export interface UserPatch {');
    expect(result.content).toContain('email?: string | null;');
    expect(result.content).toContain('name?: string | null;');

    expect(result.content).toContain('export interface UpdateUserInput {');
    expect(result.content).toContain('id: string;');
    expect(result.content).toContain('userPatch: UserPatch;');
  });

  it('generates delete input type', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [userTable]);

    expect(result.content).toContain('export interface DeleteUserInput {');
    expect(result.content).toContain('clientMutationId?: string;');
    expect(result.content).toContain('id: string;');
  });

  it('uses schema-derived requiredness for create input fields', () => {
    const productTable = createTable({
      name: 'Product',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        { name: 'sku', type: fieldTypes.string },
        { name: 'categoryId', type: fieldTypes.uuid },
      ],
      query: {
        all: 'products',
        one: 'product',
        create: 'createProduct',
        update: 'updateProduct',
        delete: 'deleteProduct',
      },
    });

    const registry = createTypeRegistry({
      CreateProductInput: {
        kind: 'INPUT_OBJECT',
        name: 'CreateProductInput',
        inputFields: [
          {
            name: 'product',
            type: createNonNull(createTypeRef('INPUT_OBJECT', 'ProductInput')),
          },
          {
            name: 'clientMutationId',
            type: createTypeRef('SCALAR', 'String'),
          },
        ],
      },
      ProductInput: {
        kind: 'INPUT_OBJECT',
        name: 'ProductInput',
        inputFields: [
          {
            name: 'sku',
            type: createNonNull(createTypeRef('SCALAR', 'String')),
          },
          {
            name: 'categoryId',
            type: createTypeRef('SCALAR', 'UUID'),
          },
        ],
      },
    });

    const result = generateInputTypesFile(registry, new Set(), [productTable]);

    expect(result.content).toContain('export interface CreateProductInput {');
    expect(result.content).toContain('product: {');
    expect(result.content).toContain('sku: string;');
    expect(result.content).toContain('categoryId?: string;');
  });
});

// ============================================================================
// Tests - Custom Input Types (from TypeRegistry)
// ============================================================================

describe('custom input types', () => {
  it('generates input types from TypeRegistry', () => {
    const usedInputTypes = new Set(['LoginInput', 'RegisterInput']);
    const result = generateInputTypesFile(
      sampleTypeRegistry,
      usedInputTypes,
      [],
    );

    expect(result.content).toContain('export interface LoginInput {');
    expect(result.content).toContain('email: string;'); // Non-null
    expect(result.content).toContain('password: string;'); // Non-null
    expect(result.content).toContain('rememberMe?: boolean;'); // Optional
  });

  it('generates enum types from TypeRegistry', () => {
    const usedInputTypes = new Set(['UserRole']);
    const result = generateInputTypesFile(
      sampleTypeRegistry,
      usedInputTypes,
      [],
    );

    // Babel generates double quotes for string literals
    expect(result.content).toContain(
      'export type UserRole = "ADMIN" | "USER" | "GUEST";',
    );
  });

  it('emits unknown aliases for custom scalars used in table fields', () => {
    const tableWithCustomScalar = createTable({
      name: 'Asset',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        {
          name: 'thumbnail',
          type: { gqlType: 'ImageAsset', isArray: false } as FieldType,
        },
      ],
    });

    const registry = createTypeRegistry({
      ImageAsset: {
        kind: 'SCALAR',
        name: 'ImageAsset',
      },
    });

    const result = generateInputTypesFile(registry, new Set(), [
      tableWithCustomScalar,
    ]);

    expect(result.content).toContain('export type ImageAsset = unknown;');
    expect(result.content).toContain('thumbnail?: ImageAsset | null;');
  });

  it('does not alias table entity names as custom scalars', () => {
    const user = createTable({
      name: 'User',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        { name: 'email', type: fieldTypes.string },
      ],
    });
    const post = createTable({
      name: 'Post',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        {
          name: 'author',
          type: { gqlType: 'User', isArray: false } as FieldType,
        },
      ],
    });

    const result = generateInputTypesFile(new Map(), new Set(), [user, post]);

    expect(result.content).toContain('export interface User {');
    expect(result.content).not.toContain('export type User = unknown;');
  });
});

// ============================================================================
// Tests - Payload/Return Types
// ============================================================================

describe('payload types', () => {
  it('generates payload types for custom operations', () => {
    const usedInputTypes = new Set<string>();
    const usedPayloadTypes = new Set(['LoginPayload']);
    const result = generateInputTypesFile(
      sampleTypeRegistry,
      usedInputTypes,
      [],
      usedPayloadTypes,
    );

    expect(result.content).toContain('export interface LoginPayload {');
    expect(result.content).toContain('token?: string | null;');
    expect(result.content).toContain('expiresAt?: string | null;');
  });

  it('generates Select types for payload types', () => {
    const usedInputTypes = new Set<string>();
    const usedPayloadTypes = new Set(['LoginPayload']);
    const result = generateInputTypesFile(
      sampleTypeRegistry,
      usedInputTypes,
      [],
      usedPayloadTypes,
    );

    expect(result.content).toContain('export type LoginPayloadSelect = {');
    expect(result.content).toContain('token?: boolean;');
    expect(result.content).toContain('expiresAt?: boolean;');
    expect(result.content).toContain('user?: boolean;');
  });
});

// ============================================================================
// Tests - Helper Functions
// ============================================================================

describe('collectInputTypeNames', () => {
  it('collects Input type names from operations', () => {
    const operations = [
      {
        args: [
          {
            name: 'input',
            type: createNonNull(createTypeRef('INPUT_OBJECT', 'LoginInput')),
          },
        ] as Argument[],
      },
      {
        args: [
          {
            name: 'data',
            type: createTypeRef('INPUT_OBJECT', 'RegisterInput'),
          },
        ] as Argument[],
      },
    ];

    const result = collectInputTypeNames(operations);

    expect(result.has('LoginInput')).toBe(true);
    expect(result.has('RegisterInput')).toBe(true);
  });

  it('collects Filter type names', () => {
    const operations = [
      {
        args: [
          { name: 'filter', type: createTypeRef('INPUT_OBJECT', 'UserFilter') },
        ] as Argument[],
      },
    ];

    const result = collectInputTypeNames(operations);

    expect(result.has('UserFilter')).toBe(true);
  });
});

describe('collectPayloadTypeNames', () => {
  it('collects Payload type names from operations', () => {
    const operations = [
      { returnType: createTypeRef('OBJECT', 'LoginPayload') },
      { returnType: createTypeRef('OBJECT', 'RegisterPayload') },
    ];

    const result = collectPayloadTypeNames(operations);

    expect(result.has('LoginPayload')).toBe(true);
    expect(result.has('RegisterPayload')).toBe(true);
  });

  it('includes Connection types', () => {
    const operations = [
      { returnType: createTypeRef('OBJECT', 'UsersConnection') },
    ];

    const result = collectPayloadTypeNames(operations);

    expect(result.has('UsersConnection')).toBe(true);
  });
});

// ============================================================================
// Tests - Plugin-Injected Condition Fields (e.g., VectorSearchPlugin)
// ============================================================================

describe('plugin-injected orderBy values', () => {
  const contactTable = createTable({
    name: 'Contact',
    fields: [
      { name: 'id', type: fieldTypes.uuid },
      { name: 'name', type: fieldTypes.string },
      { name: 'email', type: fieldTypes.string },
      {
        name: 'embedding',
        type: { gqlType: 'Vector', isArray: false } as FieldType,
      },
    ],
    query: {
      all: 'contacts',
      one: 'contact',
      create: 'createContact',
      update: 'updateContact',
      delete: 'deleteContact',
    },
  });

  it('includes plugin-injected orderBy values from TypeRegistry', () => {
    const registry = createTypeRegistry({
      ContactsOrderBy: {
        kind: 'ENUM',
        name: 'ContactsOrderBy',
        enumValues: [
          'PRIMARY_KEY_ASC',
          'PRIMARY_KEY_DESC',
          'NATURAL',
          'ID_ASC',
          'ID_DESC',
          'NAME_ASC',
          'NAME_DESC',
          'EMAIL_ASC',
          'EMAIL_DESC',
          'EMBEDDING_ASC',
          'EMBEDDING_DESC',
          // Plugin-injected values from VectorSearchPlugin
          'EMBEDDING_DISTANCE_ASC',
          'EMBEDDING_DISTANCE_DESC',
        ],
      },
    });

    const result = generateInputTypesFile(registry, new Set(), [contactTable]);

    expect(result.content).toContain('export type ContactsOrderBy =');
    // Standard column-derived values
    expect(result.content).toContain('"ID_ASC"');
    expect(result.content).toContain('"NAME_DESC"');
    // Plugin-injected values
    expect(result.content).toContain('"EMBEDDING_DISTANCE_ASC"');
    expect(result.content).toContain('"EMBEDDING_DISTANCE_DESC"');
  });

  it('does not generate Condition types', () => {
    const result = generateInputTypesFile(new Map(), new Set(), [contactTable]);

    // Condition types should NOT be generated
    expect(result.content).not.toContain('ContactCondition');
  });
});

// ============================================================================
// Tests - Edge Cases
// ============================================================================

describe('edge cases', () => {
  it('handles table with no fields', () => {
    const emptyTable = createTable({ name: 'Empty', fields: [] });
    const result = generateInputTypesFile(new Map(), new Set(), [emptyTable]);

    expect(result.content).toContain('export interface Empty {');
    expect(result.content).toContain('export interface EmptyFilter {');
  });

  it('handles table with only id field', () => {
    const minimalTable = createTable({
      name: 'Minimal',
      fields: [{ name: 'id', type: fieldTypes.uuid }],
    });
    const result = generateInputTypesFile(new Map(), new Set(), [minimalTable]);

    expect(result.content).toContain('export interface Minimal {');
    expect(result.content).toContain('id: string;');
  });

  it('handles circular relations gracefully', () => {
    // User has posts, Post has author (User)
    const tables = [userTableWithRelations, postTable];
    const result = generateInputTypesFile(new Map(), new Set(), tables);

    // Should not cause infinite loops or errors
    expect(result.content).toContain('export type UserSelect = {');
    expect(result.content).toContain('export type PostSelect = {');
  });

  it('handles unknown input type gracefully', () => {
    const usedInputTypes = new Set(['UnknownType']);
    const result = generateInputTypesFile(new Map(), usedInputTypes, []);

    // Should generate a fallback type
    // Babel comment format may have slight differences
    expect(result.content).toContain("Type 'UnknownType' not found in schema");
    expect(result.content).toContain(
      'export type UnknownType = Record<string, unknown>;',
    );
  });
});

// ============================================================================
// Tests - Table Field Argument Input Types (Bucket-style computed fields)
// ============================================================================

describe('table field argument input types', () => {
  it('emits Input types referenced only by table-field args', () => {
    const bucketTable = createTable({
      name: 'FooBucket',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        {
          name: 'requestBulkUploadUrls',
          type: { gqlType: 'String', isArray: true } as FieldType,
          args: [
            {
              name: 'files',
              type: createNonNull(
                createList(
                  createNonNull(
                    createTypeRef('INPUT_OBJECT', 'FooBulkUploadFileInput'),
                  ),
                ),
              ),
              isRequired: true,
            },
          ],
        },
      ],
    });

    const registry = createTypeRegistry({
      FooBulkUploadFileInput: {
        kind: 'INPUT_OBJECT',
        name: 'FooBulkUploadFileInput',
        inputFields: [
          {
            name: 'fileName',
            type: createNonNull(createTypeRef('SCALAR', 'String')),
          },
          {
            name: 'contentType',
            type: createTypeRef('SCALAR', 'String'),
          },
          {
            name: 'sizeBytes',
            type: createNonNull(createTypeRef('SCALAR', 'Int')),
          },
        ],
      },
    });

    const result = generateInputTypesFile(registry, new Set(), [bucketTable]);

    expect(result.content).toContain(
      'export interface FooBulkUploadFileInput {',
    );
    expect(result.content).toContain('fileName: string;');
    expect(result.content).toContain('contentType?: string;');
    expect(result.content).toContain('sizeBytes: number;');
  });

  it('collectInputTypeNames discovers field-arg types when tables provided', () => {
    const bucketTable = createTable({
      name: 'FooBucket',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        {
          name: 'requestBulkUploadUrls',
          type: { gqlType: 'String', isArray: true } as FieldType,
          args: [
            {
              name: 'files',
              type: createNonNull(
                createTypeRef('INPUT_OBJECT', 'FooBulkUploadFileInput'),
              ),
              isRequired: true,
            },
          ],
        },
      ],
    });

    // Without tables: only collects from operations
    const withoutTables = collectInputTypeNames([]);
    expect(withoutTables.has('FooBulkUploadFileInput')).toBe(false);

    // With tables: also collects from field args
    const withTables = collectInputTypeNames([], [bucketTable]);
    expect(withTables.has('FooBulkUploadFileInput')).toBe(true);
  });
});

describe('CRUD nested input types', () => {
  it('collects INPUT_OBJECT types referenced by Create entity input fields', () => {
    const table = createTable({
      name: 'PlatformFunctionDefinition',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        { name: 'name', type: fieldTypes.string },
      ],
      query: {
        all: 'platformFunctionDefinitions',
        one: 'platformFunctionDefinition',
        create: 'createPlatformFunctionDefinition',
        update: 'updatePlatformFunctionDefinition',
        delete: 'deletePlatformFunctionDefinition',
      },
    });

    const registry = createTypeRegistry({
      CreatePlatformFunctionDefinitionInput: {
        kind: 'INPUT_OBJECT',
        name: 'CreatePlatformFunctionDefinitionInput',
        inputFields: [
          {
            name: 'platformFunctionDefinition',
            type: createNonNull(createTypeRef('INPUT_OBJECT', 'PlatformFunctionDefinitionInput')),
          },
        ],
      },
      PlatformFunctionDefinitionInput: {
        kind: 'INPUT_OBJECT',
        name: 'PlatformFunctionDefinitionInput',
        inputFields: [
          {
            name: 'name',
            type: createTypeRef('SCALAR', 'String'),
          },
          {
            name: 'requiredConfigs',
            type: createList(createTypeRef('INPUT_OBJECT', 'FunctionRequirementInput')),
          },
        ],
      },
      FunctionRequirementInput: {
        kind: 'INPUT_OBJECT',
        name: 'FunctionRequirementInput',
        inputFields: [
          {
            name: 'name',
            type: createTypeRef('SCALAR', 'String'),
          },
          {
            name: 'required',
            type: createTypeRef('SCALAR', 'Boolean'),
          },
        ],
      },
    });

    const nested = collectCrudNestedInputTypes([table], registry);
    expect(nested.has('FunctionRequirementInput')).toBe(true);
  });

  it('generates FunctionRequirementInput interface in input-types output', () => {
    const table = createTable({
      name: 'PlatformFunctionDefinition',
      fields: [
        { name: 'id', type: fieldTypes.uuid },
        { name: 'name', type: fieldTypes.string },
      ],
      query: {
        all: 'platformFunctionDefinitions',
        one: 'platformFunctionDefinition',
        create: 'createPlatformFunctionDefinition',
        update: 'updatePlatformFunctionDefinition',
        delete: 'deletePlatformFunctionDefinition',
      },
    });

    const registry = createTypeRegistry({
      CreatePlatformFunctionDefinitionInput: {
        kind: 'INPUT_OBJECT',
        name: 'CreatePlatformFunctionDefinitionInput',
        inputFields: [
          {
            name: 'platformFunctionDefinition',
            type: createNonNull(createTypeRef('INPUT_OBJECT', 'PlatformFunctionDefinitionInput')),
          },
        ],
      },
      PlatformFunctionDefinitionInput: {
        kind: 'INPUT_OBJECT',
        name: 'PlatformFunctionDefinitionInput',
        inputFields: [
          {
            name: 'name',
            type: createTypeRef('SCALAR', 'String'),
          },
          {
            name: 'requiredConfigs',
            type: createList(createTypeRef('INPUT_OBJECT', 'FunctionRequirementInput')),
          },
        ],
      },
      PlatformFunctionDefinitionPatch: {
        kind: 'INPUT_OBJECT',
        name: 'PlatformFunctionDefinitionPatch',
        inputFields: [
          {
            name: 'name',
            type: createTypeRef('SCALAR', 'String'),
          },
          {
            name: 'requiredConfigs',
            type: createList(createTypeRef('INPUT_OBJECT', 'FunctionRequirementInput')),
          },
        ],
      },
      FunctionRequirementInput: {
        kind: 'INPUT_OBJECT',
        name: 'FunctionRequirementInput',
        inputFields: [
          {
            name: 'name',
            type: createTypeRef('SCALAR', 'String'),
          },
          {
            name: 'required',
            type: createTypeRef('SCALAR', 'Boolean'),
          },
        ],
      },
    });

    const result = generateInputTypesFile(registry, new Set(), [table]);
    expect(result.content).toContain('export interface FunctionRequirementInput {');
    expect(result.content).toContain('name?: string;');
    expect(result.content).toContain('required?: boolean;');
  });
});

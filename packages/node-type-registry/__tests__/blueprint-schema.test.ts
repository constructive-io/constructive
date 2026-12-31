import Ajv from 'ajv';

import { blueprintDefinitionJsonSchema } from '../src/blueprint-schema.generated';

const ajv = new Ajv({ strict: false, allErrors: true });
for (const format of ['column-ref', 'uuid', 'function-ref', 'labeled']) ajv.addFormat(format, true);
const validate = ajv.compile(blueprintDefinitionJsonSchema);

const TEAM = { $type: 'AuthzEntityMembership', privileges: ['select', 'insert', 'update', 'delete'], data: { entity_field: 'entity_id', membership_type: 2 } };

function errors(definition: unknown): string[] {
  return validate(definition) ? [] : validate.errors.map((error) => `${error.instancePath} ${error.message}`);
}

const table = (extra: Record<string, unknown> = {}) => ({
  tables: [{ table_name: 'projects', nodes: ['DataId', { $type: 'DataEntityMembership', data: { entity_field_name: 'entity_id' } }], policies: [TEAM], ...extra }]
});

describe('the blueprint definition JSON Schema', () => {
  test('accepts rich indexes at both levels and requires at least one key', () => {
    const expressionIndex = {
      access_method: 'btree',
      index_params: [{ expr: { function: 'lower', args: [{ column: 'email' }] } }],
      where_clause: { field: 'active', op: '=', value: true },
      include: ['payload'],
      is_unique: true,
      nulls_not_distinct: true
    };
    expect(errors({
      ...table({ indexes: [expressionIndex] }),
      indexes: [{ table_name: 'projects', access_method: 'btree', columns: ['active', 'email'], op_classes: [null, 'text_ops'] }]
    })).toEqual([]);
    expect(errors(table({ indexes: [{ access_method: 'btree', index_params: [] }] }))).not.toEqual([]);
  });

  test('accepts a portable SearchSpatialAggregate source and rejects a missing source', () => {
    const aggregate = { $type: 'SearchSpatialAggregate', data: { source_table: 'child', source_fk_field: 'parent_id' } };
    expect(errors(table({ nodes: ['DataId', aggregate] }))).toEqual([]);
    expect(errors(table({ nodes: [{ ...aggregate, data: { source_fk_field: 'parent_id' } }] }))).not.toEqual([]);
  });

  test('a blueprint with tables, fields, relations and constraints at both levels passes', () => {
    const definition = {
      ...table({
        fields: [{ name: 'status', type: { name: 'text' }, default: { value: 'pending' }, is_required: true, index: 'btree' }],
        check_constraints: [{ $type: 'CheckOneOf', name: 'status_known', data: { column: 'status', values: ['pending', 'done'] } }]
      }),
      relations: [{ $type: 'RelationBelongsTo', source_table: 'projects', source_schema: 'app_public', target_table: 'organizations', target_schema: 'app_public', delete_action: 'r' }],
      check_constraints: [{ table_name: 'projects', $type: 'CheckNotEqual', name: 'distinct', data: { columns: ['a', 'b'] } }],
      unique_constraints: [{ table_name: 'projects', columns: ['status'] }]
    };
    expect(errors(definition)).toEqual([]);
  });

  test('a policy\'s data is checked against its Authz node, closed', () => {
    expect(errors(table({ policies: [{ ...TEAM, data: { ...TEAM.data, is_admn: true } }] }))).toContain('/tables/0/policies/0/data must NOT have additional properties');
    expect(errors(table({ policies: [{ ...TEAM, data: { ...TEAM.data, mask_table: 'notes' } }] }))).toContain('/tables/0/policies/0/data must NOT have additional properties');
    expect(errors(table({ policies: [{ $type: 'AuthzComposite', data: { OR: [{ A_Const: { boolval: true } }] } }] }))).toContain(
      '/tables/0/policies/0/data/OR/0 must NOT have additional properties'
    );
    expect(errors(table({ policies: [{ $type: 'AuthzComposite', data: { OR: [{ AuthzEntityMembership: { entity_field: 'entity_id' } }] } }] })).length).toBeGreaterThan(0);
  });

  test('a policy entry takes only the keys the backend reads', () => {
    expect(errors(table({ policies: [{ ...TEAM, permisive: false }] }))).toContain('/tables/0/policies/0 must NOT have additional properties');
    expect(errors(table({ policies: [{ ...TEAM, $type: 'AuthzNoSuchNode' }] }))).toContain('/tables/0/policies/0/$type must be equal to one of the allowed values');
  });

  test('only policies with required caller inputs need data', () => {
    expect(errors(table({ policies: [{ $type: 'AuthzEntityMembership' }] }))).toContain("/tables/0/policies/0 must have required property 'data'");
    expect(errors(table({ policies: [{ $type: 'AuthzAllowAll' }] }))).toEqual([]);
    expect(errors(table({ policies: [{ $type: 'AuthzAllowAll', privileges: ['update'], with_check: { $type: 'AuthzEntityMembership' } }] }))).toContain(
      "/tables/0/policies/0/with_check must have required property 'data'"
    );
  });

  test('each relation end names a table or a module table, not both', () => {
    const module = { type: 'agent', scope: 'org', table: 'message' };
    const relates = (ends: Record<string, unknown>) => ({
      ...table(),
      relations: [{ $type: 'RelationBelongsTo', delete_action: 'r', ...ends }]
    });
    expect(errors(relates({}))).not.toEqual([]);
    expect(errors(relates({ source_table: 'projects' }))).not.toEqual([]);
    expect(errors(relates({ source_table: 'projects', target_module: module }))).toEqual([]);
    expect(errors(relates({ source_table: 'projects', target_module: module, delete_action: undefined }))).toContain(
      "/relations/0 must have required property 'delete_action'"
    );
    expect(errors(relates({ source_table: 'projects', target_schema: 'app_public', target_module: module }))).not.toEqual([]);
    expect(errors(relates({ source_table: 'projects', target_table: 'messages', target_module: module }))).not.toEqual([]);
  });

  test('each table has one target and nodes that require data cannot use shorthand', () => {
    const module = { type: 'agent', scope: 'org', table: 'message' };
    expect(errors({ tables: [{}] })).not.toEqual([]);
    expect(errors({ tables: [{ module }] })).toEqual([]);
    expect(errors(table({ module }))).not.toEqual([]);
    const install = { type: 'agent', scope: 'org' };
    const provisions = { message: { policies: [TEAM] } };
    expect(errors({ tables: [{ module: install, provisions }] })).toEqual([]);
    expect(errors({ tables: [{ module: install }] })).not.toEqual([]);
    expect(errors({ tables: [{ module, provisions }] })).not.toEqual([]);
    expect(errors({ tables: [{ module: install, provisions, policies: [TEAM] }] })).not.toEqual([]);
    expect(errors(table({ nodes: ['DataId'] }))).toEqual([]);
    expect(errors(table({ nodes: ['AuthzColumnSecurity'] }))).not.toEqual([]);
  });

  test.each(['AuthzValueExists', 'AuthzValueMatch'])('%s requires a nonempty join', ($type) => {
    expect(errors(table({ policies: [{ $type, data: { ref_schema: 'app_public', ref_table: 'teams', join: [] } }] }))).toContain(
      '/tables/0/policies/0/data/join must NOT have fewer than 1 items'
    );
  });

  test('junction policies use the same validation as table policies', () => {
    const junction = (policy: Record<string, unknown>) => ({
      ...table(),
      relations: [{ $type: 'RelationManyToMany', source_table: 'projects', target_table: 'labels', policies: [policy] }]
    });
    expect(errors(junction(TEAM))).toEqual([]);
    expect(errors(junction({ $type: 'AuthzNoSuchNode' }))).not.toEqual([]);
    expect(errors(junction({ $type: 'AuthzEntityMembership' }))).toContain("/relations/0/policies/0 must have required property 'data'");
  });

  test('a with_check override is for update only', () => {
    const check = { $type: 'AuthzValueAllowed', data: { column: 'role', allowed: ['member'], operator: 'in' } };
    expect(errors(table({ policies: [{ ...TEAM, privileges: ['update'], with_check: check }] }))).toEqual([]);
    expect(errors(table({ policies: [{ ...TEAM, privileges: ['select', 'update'], with_check: check }] }))).toContain('/tables/0/policies/0/privileges/0 must match pattern "^[Uu][Pp][Dd][Aa][Tt][Ee]$"');
  });

  // An attribute is a row of the database's step_up_attributes, so the schema
  // checks the shape of a name and the guard judges the name at run time.
  test.each(['GuardStepUp', 'DataLock'])('%s names any attribute by its shape', ($type) => {
    const guard = (data: Record<string, unknown>) => table({ nodes: [{ $type, data }] });
    for (const attribute of ['password', 'mfa', 'password_or_mfa', 'fresh_auth', 'human']) {
      expect(errors(guard({ step_up_type: attribute }))).toEqual([]);
    }
    expect(errors(guard({ step_up_type: 'Human' }))).toContain('/tables/0/nodes/0/data/step_up_type must match pattern "^[a-z][a-z0-9_]*$"');
  });

  test('a DataFileRef node binds a file column to a storage module and a bucket', () => {
    const nodes = (...refs: Record<string, unknown>[]) => table({ nodes: refs.map((data) => ({ $type: 'DataFileRef', data })) });
    expect(
      errors(
        nodes(
          { field: 'logo', storage: { scope: 'org' }, bucket: 'org-files', is_public: false },
          { field: 'contract', storage: { scope: 'properties' }, bucket: 'properties-files', is_public: false },
          { field: 'attachment', storage: { scope: 'app' } },
          { field: 'avatar', storage: { scope: 'app', key: 'vault' }, bucket_tags: ['images'], is_public: true, enforce_fk: false },
          { field: 'photo' }
        )
      )
    ).toEqual([]);
    expect(errors(nodes({ storage: { scope: 'org' } }))).toContain('/tables/0/nodes/0/data must have required property \'field\'');
    expect(errors(nodes({ field: 'photo', enforce_fk: true }))).toContain('/tables/0/nodes/0/data/enforce_fk must be equal to constant');
  });

  test('a DataStatusField default is a FieldDefault, as the backend reads it', () => {
    const status = (data: Record<string, unknown>) => table({ nodes: [{ $type: 'DataStatusField', data }] });
    expect(errors(status({ field_name: 'status', allowed_values: ['open', 'full'], is_required: false, default_value: { value: 'open' } }))).toEqual([]);
    expect(errors(status({ field_name: 'status', default_value: 'open' }))).toContain('/tables/0/nodes/0/data/default_value must be object');
  });

  test('a check constraint names one of the backend\'s check types', () => {
    expect(errors(table({ check_constraints: [{ $type: 'CheckOwnedRelation', name: 'x', data: { column: 'a' } }] }))).toContain(
      '/tables/0/check_constraints/0/$type must be equal to one of the allowed values'
    );
  });

  test('a file field states its processing lanes, or false', () => {
    const photo = (processing: unknown) => table({ fields: [{ name: 'photo', type: { name: 'image' }, processing }] });
    expect(errors(photo(false))).toEqual([]);
    expect(errors(photo({ versions: [{ name: 'thumb', width: 64 }], embedding: true, extraction: false }))).toEqual([]);
    expect(errors(photo(true)).length).toBeGreaterThan(0);
    expect(errors(photo({ versions: 'all' })).length).toBeGreaterThan(0);
  });
});

describe('the defaults of the blueprint definition JSON Schema', () => {
  // A client that fills the defaults before it checks a definition (ajv's useDefaults) refuses a node that leaves a
  // key out when that key's default is not a value of its own schema.
  test('each default is a value its own schema accepts', () => {
    const refs = new Ajv({ strict: false, allErrors: true });
    for (const format of ['column-ref', 'uuid', 'function-ref', 'labeled']) refs.addFormat(format, true);
    refs.addSchema(blueprintDefinitionJsonSchema, 'blueprint');
    const refused: string[] = [];
    const walk = (node: unknown, pointer: string): void => {
      if (node === null || typeof node !== 'object' || Array.isArray(node)) return;
      const schema = node as Record<string, unknown>;
      if ('default' in schema && !refs.validate({ $ref: `blueprint#${pointer}` }, schema.default)) refused.push(`${pointer} default ${JSON.stringify(schema.default)}`);
      for (const keyword of ['properties', '$defs', 'definitions', 'patternProperties']) {
        const map = schema[keyword];
        if (map && typeof map === 'object') for (const [name, child] of Object.entries(map)) walk(child, `${pointer}/${keyword}/${name}`);
      }
      for (const keyword of ['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains', 'propertyNames']) walk(schema[keyword], `${pointer}/${keyword}`);
      for (const keyword of ['anyOf', 'oneOf', 'allOf', 'items']) {
        const list = schema[keyword];
        if (Array.isArray(list)) list.forEach((child, index) => walk(child, `${pointer}/${keyword}/${index}`));
      }
    };
    walk(blueprintDefinitionJsonSchema, '');
    expect(refused).toEqual([]);
  });
});

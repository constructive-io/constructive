import { type AppSpec, type AppSpecDelta, liveSpec, mergeLiveModel, planAppUpdate, planDelta, resolveAppPlan } from '../src';

const spec: AppSpec = {
  version: 1,
  name: 'Shift planner',
  backend: { kind: 'custom', entities: [{ name: 'shifts', fields: [] }] },
  ui: { nav: ['volunteerShifts'], resources: { volunteerShifts: { label: 'Volunteers' } } },
  seed: { shifts: [{ title: 'Morning' }] }
};

it('does not replan a field that already landed since the last rendered view', () => {
  const model = (withTitle: boolean) => mergeLiveModel({
    databaseId: 'db',
    hash: 'hash',
    meta: null,
    schema: { databaseId: 'db', hash: 'hash', tables: [{ id: 'shifts', name: 'shifts', access: 'shared', columns: withTitle ? [
      { id: 'title', name: 'title', type: 'text', isRequired: false, default: null }
    ] : [], foreignKeys: [] }] }
  });
  const view = liveSpec({ model: model(false), overlay: null, seeded: {}, fallbackName: spec.name });
  const next = {
    ...view.spec,
    backend: { kind: 'custom' as const, entities: [{ name: 'shifts', fields: [{ name: 'title', type: 'text' as const }] }] }
  };
  expect(planAppUpdate(next, view, model(false))).toMatchObject({
    ok: true, delta: { calls: [expect.objectContaining({ tool: 'create_field' })] }
  });
  expect(planAppUpdate(next, view, model(true))).toMatchObject({
    ok: true, delta: { calls: [] }
  });
});

it('restores declined removals off the screens and requires dependent approvals', () => {
  const delta: AppSpecDelta = {
    calls: [], additions: [], warnings: [], uiOnly: false, seed: { from: {}, kept: [], rows: 0 },
    destructive: [
      {
        id: 'drop-key', kind: 'drop_key', path: '', title: '', loses: '',
        call: { tool: 'delete_field', params: { table_name: 'shifts', field_name: 'volunteer_id' } }
      },
      {
        id: 'drop-table', kind: 'drop_table', path: '', title: '', loses: '',
        requires: ['drop-key'],
        call: { tool: 'delete_table', params: { table_name: 'volunteer_shifts' } },
        kept: { entity: { name: 'volunteer_shifts', fields: [] } }
      }
    ]
  };
  expect(() => resolveAppPlan(spec, delta, ['drop-table'])).toThrow('Approve drop-key together with drop-table');
  const declined = resolveAppPlan(spec, delta, [], { sampleRows: false });
  expect(declined.calls).toEqual([]);
  expect(declined.spec.seed).toBeUndefined();
  expect(declined.spec.backend).toMatchObject({ entities: [{ name: 'shifts' }, { name: 'volunteer_shifts' }] });
  expect(declined.spec.ui).toEqual({ resources: { volunteerShifts: { label: 'Volunteers', hidden: true } } });
  expect(spec.ui.nav).toEqual(['volunteerShifts']);
  expect(resolveAppPlan(spec, delta, ['drop-table', 'drop-key']).calls).toEqual(
    delta.destructive.map(({ call }) => call)
  );
});

it('requires dropping every removed table that still references a selected table', () => {
  const previous: AppSpec = {
    version: 1,
    name: 'Projects',
    backend: {
      kind: 'custom',
      entities: [
        { name: 'projects', fields: [] },
        { name: 'notes', fields: [], belongsTo: [{ field: 'project_id', to: 'projects' }] },
        { name: 'tags', fields: [] }
      ],
      links: [{ name: 'project_tags', between: ['projects', 'tags'] }]
    }
  };
  const next: AppSpec = {
    ...previous,
    backend: { kind: 'custom', entities: [{ name: 'tags', fields: [] }] }
  };
  const planned = planDelta(previous, next);
  if (planned.ok === false) throw new Error(JSON.stringify(planned.refused));
  const onlyProject = ['drop_table:projects'];
  expect(() => resolveAppPlan(next, planned.delta, onlyProject)).toThrow(/drop_table:notes.*drop_link:project_tags|drop_link:project_tags.*drop_table:notes/);
  const approved = resolveAppPlan(next, planned.delta, [...onlyProject, 'drop_table:notes', 'drop_link:project_tags']);
  expect(approved.calls).toEqual(['project_tags', 'notes', 'projects'].map((table_name) => ({
    tool: 'delete_table', params: { table_name }
  })));
});

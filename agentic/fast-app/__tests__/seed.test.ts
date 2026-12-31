import { buildSchema, graphqlSync, parse, print } from 'graphql';

import type { AppSpec } from '../src/app-spec/types';
import type { GraphqlExecute, LiveMetaTable } from '../src/meta/live-meta';
import {
  countDocument,
  countRows,
  findSkippedSeedTables,
  mergeSeedRows,
  parseCounts,
  pendingSeedRowCount,
  runAppSeedPipeline,
  runSeed,
  runSeedStep,
  skippedSeedText
} from '../src/seed';

const META: LiveMetaTable[] = [
  {
    name: 'projects',
    fields: [
      { name: 'id' },
      { name: 'ownerId', isNotNull: true, hasDefault: false },
      { name: 'title' }
    ],
    constraints: { primaryKey: { name: 'projects_pkey', fields: [{ name: 'id' }] }, unique: [], foreignKey: [] },
    inflection: { tableType: 'Project', createInputType: 'CreateProjectInput' },
    query: { all: 'projects', create: 'createProject' }
  },
  {
    name: 'tasks',
    fields: [
      { name: 'id' },
      { name: 'projectId' },
      { name: 'ownerId', isNotNull: true, hasDefault: false },
      { name: 'name' }
    ],
    constraints: { primaryKey: { name: 'tasks_pkey', fields: [{ name: 'id' }] }, unique: [], foreignKey: [] },
    inflection: { tableType: 'Task', createInputType: 'CreateTaskInput' },
    query: { all: 'tasks', create: 'createTask' }
  }
];

const SESSION = { endpoint: 'http://example.test/graphql', token: 'tok-owner', userId: 'owner-1' };

const SPEC: AppSpec = {
  version: 1,
  name: 'Tracker',
  backend: {
    kind: 'custom',
    entities: [
      { name: 'projects', fields: [{ name: 'title', type: 'text', required: true }] },
      {
        name: 'tasks',
        fields: [{ name: 'name', type: 'text', required: true }],
        belongsTo: [{ field: 'project_id', to: 'projects' }]
      }
    ]
  },
  seed: {
    projects: [{ title: 'Alpha' }, { title: 'Beta' }],
    tasks: [
      { project_id: '@projects[0]', name: 'Spec' },
      { project_id: '@projects[1]', name: 'Ship' }
    ]
  }
};

describe('post-build seed pipeline', () => {
  it('keeps landed seed rows as a prefix whether the request is a full list or only the tail', () => {
    const existing = { projects: [{ title: 'Alpha', priority: 1 }], tasks: [{ name: 'Spec' }] };
    const full = [{ priority: 1, title: 'Alpha' }, { title: 'Beta' }];
    expect(mergeSeedRows(existing, { projects: full })).toEqual({ ...existing, projects: full });
    expect(mergeSeedRows(existing, { projects: [{ title: 'Beta' }], tasks: [] }))
      .toEqual({ ...existing, projects: full });
  });

  it('checkpoints the result before preview, verifies, then commits', async () => {
    const events: string[] = [];
    const result = await runAppSeedPipeline({
      prepare: async () => ({
        context: 'owner', seed: { spec: { ...SPEC, seed: {} }, tables: META, session: SESSION }
      }),
      afterSeed: async (context, seed) => { events.push(`seed:${context}:${seed?.inserted}`); },
      startPreview: async () => { events.push('preview'); return 'preview URL'; },
      verify: async (context, preview) => {
        events.push(`verify:${context}:${preview}`);
        return 'verified';
      },
      commit: async () => { events.push('commit'); return 'commit id'; }
    });
    expect(events).toEqual(['seed:owner:0', 'preview', 'verify:owner:preview URL', 'commit']);
    expect(result).toMatchObject({
      seed: { inserted: 0 }, preview: 'preview URL', verification: 'verified', commit: 'commit id'
    });
  });

  it('allows sign-in without seed data but never commits a failed verification', async () => {
    const afterSeed = jest.fn(async () => {});
    const commit = jest.fn(async () => {});
    await expect(runAppSeedPipeline({
      prepare: async () => ({ context: 'owner', seed: null }),
      afterSeed,
      startPreview: async () => 'preview URL',
      verify: async () => { throw new Error('verification failed'); },
      commit
    })).rejects.toThrow('verification failed');
    expect(afterSeed).toHaveBeenCalledWith('owner', null, undefined);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('seed-empty helpers', () => {
  it('builds a batched totalCount query and parses counts including rejected aliases', () => {
    expect(countDocument(['projects', 'tasks'])).toBe(
      print(parse('query SeedCounts { c0: projects { totalCount } c1: tasks { totalCount } }'))
    );
    expect(parseCounts({ c0: { totalCount: 0 }, c1: null }, 2)).toEqual([0, null]);
  });

  it('counts rows per table via countRows', async () => {
    const execute: GraphqlExecute = jest.fn(async () => ({
      data: { c0: { totalCount: 0 }, c1: { totalCount: 4 } }
    }));
    const counts = await countRows(['projects', 'tasks', 'missing'], META, SESSION, { execute });
    expect(counts.get('projects')).toBe(0);
    expect(counts.get('tasks')).toBe(4);
    expect(counts.get('missing')).toBeNull();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('does not send an empty count request when no table is on the API', async () => {
    const execute: GraphqlExecute = jest.fn();
    await expect(countRows(['missing'], META, SESSION, { execute })).resolves.toEqual(new Map([['missing', null]]));
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('runSeed', () => {
  it('runs one mutation for a level using the API names, with the same wrapper attribution as the variables', async () => {
    const schema = buildSchema(`
      type Query { unused: String }
      type Mutation { addWork(input: WorkInput!): WorkPayload, addLabel(input: LabelInput!): LabelPayload }
      input WorkInput { work: WorkFields! }
      input WorkFields { title: String! }
      type WorkPayload { work: Work }
      type Work { workKey: ID!, title: String! }
      input LabelInput { label: LabelFields! }
      input LabelFields { text: String! }
      type LabelPayload { label: Label }
      type Label { id: ID!, text: String! }
    `);
    const execute: GraphqlExecute = jest.fn(async (source, variableValues) => {
      const { data, errors } = graphqlSync({
        schema, source, variableValues,
        rootValue: {
          addWork: ({ input }: { input: { work: { title: string } } }) => ({ work: { workKey: input.work.title } }),
          addLabel: ({ input }: { input: { label: { text: string } } }) => ({ label: { id: input.label.text } }),
        },
      });
      return { data, errors: errors && [...errors] };
    });
    const wrapRequest = jest.fn(async (_meta, run) => run());
    await expect(runSeed(
      [{ table: 'jobs', rows: [{ title: 'job-1' }] }, { table: 'labels', rows: [{ text: 'label-1' }] }],
      [
        {
          name: 'Work', tableName: 'jobs', query: { all: 'workItems', create: 'addWork' },
          inflection: { createInputType: 'WorkInput' }, fields: [{ name: 'title' }, { name: 'workKey', isPrimaryKey: true }],
        },
        {
          name: 'Label', tableName: 'labels', query: { all: 'labels', create: 'addLabel' },
          inflection: { createInputType: 'LabelInput' }, fields: [{ name: 'text' }, { name: 'id', isPrimaryKey: true }],
        },
      ],
      SESSION,
      { execute, wrapRequest },
    )).resolves.toEqual({ ids: { jobs: ['job-1'], labels: ['label-1'] }, inserted: 2, requests: 1 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(wrapRequest).toHaveBeenCalledWith({
      tables: new Map([['jobs', 1], ['labels', 1]]),
      rowCount: 2,
      variables: { r0: { work: { title: 'job-1' } }, r1: { label: { text: 'label-1' } } },
    }, expect.any(Function));
  });

  it('batches by dependency level, resolves @table[i] refs, and fills ownerId', async () => {
    const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];
    let seq = 0;
    const execute: GraphqlExecute = async (query, variables = {}) => {
      calls.push({ query, variables });
      const data: Record<string, unknown> = {};
      for (const [alias, input] of Object.entries(variables)) {
        const model = Object.keys(input as Record<string, unknown>)[0];
        data[alias] = { [model]: { id: `${model}-${++seq}` } };
      }
      return { data };
    };

    const landedLevels: Array<Array<{ table: string; from: number; ids: string[] }>> = [];
    const result = await runSeed(
      [
        { table: 'tasks', rows: SPEC.seed!.tasks! },
        { table: 'projects', rows: SPEC.seed!.projects! }
      ],
      META,
      SESSION,
      {
        execute,
        onLevel: (landed) => {
          landedLevels.push(landed);
        }
      }
    );

    expect(result.inserted).toBe(4);
    expect(result.requests).toBe(2);
    expect(result.ids.projects).toEqual(['project-1', 'project-2']);
    expect(result.ids.tasks).toEqual(['task-3', 'task-4']);
    expect(landedLevels).toHaveLength(2);
    // Level 1: projects with auto-filled ownerId
    expect(calls[0].variables).toEqual({
      r0: { project: { title: 'Alpha', ownerId: 'owner-1' } },
      r1: { project: { title: 'Beta', ownerId: 'owner-1' } }
    });
    // Level 2: tasks with resolved projectId refs
    expect(calls[1].variables).toEqual({
      r0: { task: { projectId: 'project-1', name: 'Spec', ownerId: 'owner-1' } },
      r1: { task: { projectId: 'project-2', name: 'Ship', ownerId: 'owner-1' } }
    });
  });

  it('validates unknown columns before issuing any GraphQL request', async () => {
    const execute: GraphqlExecute = jest.fn();
    await expect(
      runSeed(
        [{ table: 'projects', rows: [{ bogus_column: 'x' }] }],
        META,
        SESSION,
        { execute }
      )
    ).rejects.toThrow(/bogus_column/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('records landed prefix via onLevel and names the rejected row on partial failure', async () => {
    const landed: Array<{ table: string; from: number; ids: string[] }> = [];
    const execute: GraphqlExecute = async () => ({
      data: {
        r0: { project: { id: 'p-1' } },
        r1: null
      },
      errors: [{ message: 'duplicate title', path: ['r1'] }]
    });

    await expect(
      runSeed(
        [{ table: 'projects', rows: [{ title: 'Alpha' }, { title: 'Beta' }] }],
        META,
        SESSION,
        {
          execute,
          onLevel: (rows) => {
            landed.push(...rows);
          }
        }
      )
    ).rejects.toThrow(/projects\[1\]: duplicate title/);

    expect(landed).toEqual([{ table: 'projects', from: 0, ids: ['p-1'] }]);
  });
});

describe('runSeedStep', () => {
  it('skips non-empty tables and transitively skips tables pointing at them', async () => {
    const execute: GraphqlExecute = jest.fn(async (query) => {
      if (query.startsWith('query SeedCounts')) {
        return { data: { c0: { totalCount: 2 }, c1: { totalCount: 0 } } };
      }
      throw new Error(`unexpected mutation: ${query}`);
    });

    const skippedCalls: number[] = [];
    const result = await runSeedStep({
      spec: SPEC,
      tables: META,
      session: SESSION,
      execute,
      onSkipped: () => {
        skippedCalls.push(1);
      }
    });

    expect(result.inserted).toBe(0);
    expect(result.requests).toBe(0);
    expect(result.skipped).toEqual([
      { table: 'projects', rows: 2, why: 'has-rows' },
      { table: 'tasks', rows: 2, why: 'points-at', at: 'projects' }
    ]);
    expect(result.ids).toEqual({
      projects: [null, null],
      tasks: [null, null]
    });
    expect(skippedCalls).toHaveLength(1);
    expect(skippedSeedText(result.skipped)).toBe(
      'Sample rows skipped: projects (has rows), tasks (its rows point at projects).'
    );
  });

  it('does not permanently suppress seeding when a table count fails transiently', async () => {
    let countsFail = true;
    let seq = 0;
    const execute: GraphqlExecute = jest.fn(async (query, variables = {}) => {
      if (query.startsWith('query SeedCounts')) {
        if (countsFail) return { errors: [{ message: 'temporary timeout' }] };
        return { data: { c0: { totalCount: 0 }, c1: { totalCount: 0 } } };
      }
      const data: Record<string, unknown> = {};
      for (const [alias, input] of Object.entries(variables)) {
        const model = Object.keys(input as Record<string, unknown>)[0];
        data[alias] = { [model]: { id: `${model}-${++seq}` } };
      }
      return { data };
    });

    const first = await runSeedStep({
      spec: SPEC,
      tables: META,
      session: SESSION,
      execute
    });
    expect(first.inserted).toBe(0);
    expect(first.skipped).toEqual([
      { table: 'projects', rows: 2, why: 'uncounted' },
      { table: 'tasks', rows: 2, why: 'uncounted' }
    ]);
    expect(first.ids.projects).toBeUndefined();
    expect(first.ids.tasks).toBeUndefined();
    expect(pendingSeedRowCount(SPEC, first.ids)).toBe(4);

    countsFail = false;
    const retry = await runSeedStep({
      spec: SPEC,
      tables: META,
      session: SESSION,
      seeded: first.ids,
      execute
    });
    expect(retry.inserted).toBe(4);
    expect(retry.ids.projects).toHaveLength(2);
    expect(retry.ids.tasks).toHaveLength(2);
  });

  it('is idempotent on re-run once landed ids are recorded and inserts only appended rows', async () => {
    let seq = 0;
    const execute: GraphqlExecute = jest.fn(async (query, variables = {}) => {
      if (query.startsWith('query SeedCounts')) {
        return { data: { c0: { totalCount: 0 }, c1: { totalCount: 0 } } };
      }
      const data: Record<string, unknown> = {};
      for (const [alias, input] of Object.entries(variables)) {
        const model = Object.keys(input as Record<string, unknown>)[0];
        data[alias] = { [model]: { id: `${model}-${++seq}` } };
      }
      return { data };
    });

    const first = await runSeedStep({
      spec: SPEC,
      tables: META,
      session: SESSION,
      execute
    });
    expect(first.inserted).toBe(4);
    expect(pendingSeedRowCount(SPEC, first.ids)).toBe(0);

    // Re-run with recorded ids: zero queries, zero inserts.
    (execute as jest.Mock).mockClear();
    const rerun = await runSeedStep({
      spec: SPEC,
      tables: META,
      session: SESSION,
      seeded: first.ids,
      execute
    });
    expect(rerun.inserted).toBe(0);
    expect(rerun.requests).toBe(0);
    expect(execute).not.toHaveBeenCalled();

    // Appending one new task inserts only the new row and resolves @projects[0] from persisted ids.
    const extended: AppSpec = {
      ...SPEC,
      seed: {
        ...SPEC.seed,
        tasks: [...SPEC.seed!.tasks!, { project_id: '@projects[0]', name: 'Follow-up' }]
      }
    };
    expect(pendingSeedRowCount(extended, first.ids)).toBe(1);
    const second = await runSeedStep({
      spec: extended,
      tables: META,
      session: SESSION,
      seeded: first.ids,
      execute
    });
    expect(second.inserted).toBe(1);
    expect(second.requests).toBe(1);
    expect(second.ids.tasks).toEqual(['task-3', 'task-4', 'task-5']);
  });

  it('marks uncounted tables as skipped when totalCount is null', async () => {
    const execute: GraphqlExecute = async () => ({ data: { c0: null, c1: { totalCount: 0 } } });
    const skipped = await findSkippedSeedTables({
      spec: SPEC,
      tables: META,
      session: SESSION,
      from: { projects: 0, tasks: 0 },
      seedIfEmpty: ['projects', 'tasks'],
      seededIds: {},
      execute
    });
    expect(skipped).toEqual([
      { table: 'projects', rows: 2, why: 'uncounted' },
      { table: 'tasks', rows: 2, why: 'points-at', at: 'projects' }
    ]);
  });
});

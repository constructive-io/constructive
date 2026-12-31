import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { createActiveSkillsTracker } from '../src/skills/context';
import { parseFrontmatter, parsePromptFrontmatter, parseSkillFrontmatterLenient } from '../src/skills/frontmatter';
import { deleteLocalOverlaySkill, saveLocalOverlaySkill } from '../src/skills/local-overlay';
import { layerAllowsSkill, validateManifest } from '../src/skills/manifest';
import { materializeSkills, materializeSkillsAtomically } from '../src/skills/materialize';
import { resolveEffectiveSkills, resolveSkills } from '../src/skills/overlay';
import { DirectorySkillSource, scanSkillsDirectory } from '../src/skills/source';
import { activateSkill, createSkillTools, formatSkillsForExternalHarness, MAX_SKILL_RESOURCE_BYTES, readSkillResource } from '../src/skills/tools';

function makeSkillDir(
  root: string,
  name: string,
  body: string,
  extra?: Record<string, string>,
  requires?: string[]
) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  const requiresLine = requires ? `requires: [${requires.join(', ')}]\n` : '';
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: "${name} description"\n${requiresLine}---\n\n${body}\n`
  );
  for (const [rel, contents] of Object.entries(extra ?? {})) {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, contents);
  }
}

describe('frontmatter', () => {
  it('parses actual YAML and recovers unquoted colons without dropping metadata', () => {
    const raw = [
      '\uFEFF---', 'description: Do this: safely', 'compatibility: >-', '  Node with',
      '  filesystem access', 'metadata:', '  revision: 4', 'requires: [support]',
      'disable-model-invocation: true', '---', 'first line'
    ].join('\r\n');
    expect(parseSkillFrontmatterLenient(raw, { parentDirName: 'fallback' })).toEqual({
      ok: true,
      warnings: [expect.stringContaining('repaired')],
      data: {
        name: 'fallback', description: 'Do this: safely', requires: ['support'],
        compatibility: 'Node with filesystem access', metadata: { revision: '4' },
        disableModelInvocation: true, body: 'first line'
      }
    });
    expect(parsePromptFrontmatter('---\ndescription: prompt only\n---\nPrompt body'))
      .toMatchObject({ description: 'prompt only', body: 'Prompt body' });
  });

  it('parses name/description including quoted scalars', () => {
    const parsed = parseFrontmatter('---\nname: a-skill\ndescription: "does: things"\n---\nbody');
    expect(parsed.name).toBe('a-skill');
    expect(parsed.description).toBe('does: things');
    expect(parsed.body).toBe('body');
  });

  it('rejects files without frontmatter', () => {
    expect(() => parseFrontmatter('# no frontmatter')).toThrow(/frontmatter/);
  });

  it('parses requires as inline list, block list, or absent', () => {
    expect(
      parseFrontmatter('---\nname: a\ndescription: d\nrequires: [x, "y"]\n---\nbody').requires
    ).toEqual(['x', 'y']);
    expect(
      parseFrontmatter('---\nname: a\ndescription: d\nrequires:\n  - x\n  - y\n---\nbody')
        .requires
    ).toEqual(['x', 'y']);
    expect(parseFrontmatter('---\nname: a\ndescription: d\n---\nbody').requires).toEqual([]);
  });
});

describe('manifest', () => {
  it('rejects empty and duplicate sources', () => {
    expect(() => validateManifest({ sources: [] })).toThrow(/at least one/);
    expect(() =>
      validateManifest({ sources: [{ name: 'a' }, { name: 'a' }] })
    ).toThrow(/Duplicate/);
  });

  it('applies include/exclude filters', () => {
    expect(layerAllowsSkill({ name: 'l' }, 'x')).toBe(true);
    expect(layerAllowsSkill({ name: 'l', exclude: ['x'] }, 'x')).toBe(false);
    expect(layerAllowsSkill({ name: 'l', include: ['y'] }, 'x')).toBe(false);
    expect(layerAllowsSkill({ name: 'l', include: ['x'] }, 'x')).toBe(true);
  });
});

describe('overlay resolution + materialization', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('resolves harness > project > user, reporting collisions, malformed skills and escapes', () => {
    const harness = path.join(tmp, 'harness');
    const project = path.join(tmp, 'project');
    const agents = path.join(project, '.agents', 'skills');
    const claude = path.join(project, '.claude', 'skills');
    const user = path.join(tmp, 'user');
    makeSkillDir(harness, 'alpha', 'harness');
    makeSkillDir(agents, 'alpha', 'project');
    makeSkillDir(agents, 'beta', 'agents');
    makeSkillDir(claude, 'beta', 'claude');
    makeSkillDir(user, 'beta', 'user');
    makeSkillDir(user, 'gamma', 'user');
    fs.symlinkSync(path.join(user, 'gamma'), path.join(agents, 'escape'), 'dir');
    fs.writeFileSync(path.join(agents, 'beta', 'SKILL.md'), '# malformed');
    const { skills, diagnostics } = resolveEffectiveSkills({
      harnessSkills: scanSkillsDirectory({ dir: harness, sourceName: 'harness' }).skills,
      projectCwd: project,
      userSources: [{ dir: user, sourceName: 'user' }]
    });
    expect(skills.map(({ name, sourceName }) => [name, sourceName])).toEqual([
      ['alpha', 'harness'], ['beta', '.claude/skills'], ['gamma', 'user']
    ]);
    expect(diagnostics.map(({ kind }) => kind).sort()).toEqual([
      'collision', 'collision', 'parse-error', 'validation'
    ]);
  });

  it('safely edits, renames and removes local skills while retaining binary assets', async () => {
    const overlay = path.join(tmp, 'overlay');
    const first = { name: 'initial', description: 'has: a colon', body: 'instructions' };
    const marker = saveLocalOverlaySkill(overlay, first);
    const binary = Buffer.from([0xfe, 0, 0xff]);
    fs.writeFileSync(path.join(path.dirname(marker), 'asset.bin'), binary);
    saveLocalOverlaySkill(overlay, { ...first, name: 'renamed', previousName: 'initial' });
    const { skills } = scanSkillsDirectory({ dir: overlay, sourceName: 'local' });
    expect(skills.map((skill) => skill.name)).toEqual(['renamed']);
    const target = path.join(tmp, 'materialized');
    await materializeSkillsAtomically(target, skills);
    await expect(materializeSkillsAtomically(target, [{
      ...skills[0], files: [{ relPath: '../outside.txt', contents: 'blocked' }]
    }])).rejects.toThrow(/Invalid skill path/);
    expect(fs.readFileSync(path.join(target, 'renamed', 'asset.bin'))).toEqual(binary);
    deleteLocalOverlaySkill(overlay, 'renamed');
    expect(fs.readdirSync(overlay)).toEqual([]);
  });

  it('syncs bundled assets but skips installed dependencies', async () => {
    const files = {
      '.config': 'hidden',
      'build/runtime.js': 'build',
      'dist/index.js': 'dist',
      'a/b/c/d/e/reference.md': 'deep'
    };
    const source = path.join(tmp, 'source');
    makeSkillDir(source, 'example', 'instructions', {
      ...files,
      'node_modules/.pnpm/package/node_modules/package/index.js': 'installed dependency',
      'build/node_modules/example/data.txt': 'nested dependency'
    });
    const target = path.join(tmp, 'synced');
    await materializeSkillsAtomically(target, await new DirectorySkillSource('source', source).load());
    for (const [relative, contents] of Object.entries(files)) {
      expect(fs.readFileSync(path.join(target, 'example', relative), 'utf8')).toBe(contents);
    }
    expect(fs.existsSync(path.join(target, 'example', 'node_modules'))).toBe(false);
    expect(fs.existsSync(path.join(target, 'example', 'build', 'node_modules'))).toBe(false);
    const [skill] = scanSkillsDirectory({ dir: source, sourceName: 'local' }).skills;
    expect(activateSkill(skill).resourceCount).toBe(0);
  });

  it('lists visible skills and serves bounded text resources, never escaped files', async () => {
    makeSkillDir(tmp, 'public', 'instructions', { 'reference.md': 'read me' });
    makeSkillDir(tmp, 'hidden', 'hidden');
    const [hidden, skill] = scanSkillsDirectory({ dir: tmp, sourceName: 'test' }).skills;
    hidden.disableModelInvocation = true;
    expect(formatSkillsForExternalHarness([hidden, skill])).not.toContain('hidden');
    expect(activateSkill(skill)).toMatchObject({ text: expect.stringContaining('reference.md'), resourceCount: 1 });
    expect(readSkillResource(skill, 'reference.md')).toEqual({ binary: false, text: 'read me', bytes: 7 });
    fs.symlinkSync(hidden.filePath, path.join(skill.baseDir, 'escape.md'));
    expect(() => readSkillResource(skill, 'escape.md')).toThrow(/inside the skill directory/);
    fs.writeFileSync(path.join(skill.baseDir, 'big'), Buffer.alloc(MAX_SKILL_RESOURCE_BYTES + 1));
    expect(() => readSkillResource(skill, 'big')).toThrow(/read limit/);
    const tools = createSkillTools(() => [skill], ['public']);
    expect(tools.activate.effect).toBe('read');
    await expect(tools.activate.execute({ name: 'public' }, { cwd: tmp })).resolves.toMatchObject({
      details: { found: true, skillName: 'public' }
    });
    await expect(tools.read.execute({ name: 'public', path: 'escape.md' }, { cwd: tmp })).resolves.toMatchObject({
      details: { found: false }, failure: { message: expect.stringContaining('inside the skill directory') }
    });
  });

  it('merges layers last-write-wins and materializes with template vars', async () => {
    const base = path.join(tmp, 'base');
    const overlay = path.join(tmp, 'overlay');
    makeSkillDir(base, 'alpha', 'base alpha uses {{HARNESS_TEMPLATES_DIR}}', {
      'references/topic.md': 'base topic',
    });
    makeSkillDir(base, 'beta', 'base beta');
    makeSkillDir(overlay, 'alpha', 'overlay alpha');
    makeSkillDir(overlay, 'gamma', 'overlay gamma');

    const skills = await resolveSkills(
      { sources: [{ name: 'base' }, { name: 'overlay' }] },
      [new DirectorySkillSource('base', base), new DirectorySkillSource('overlay', overlay)]
    );

    const byName = new Map(skills.map((s) => [s.name, s]));
    expect([...byName.keys()].sort()).toEqual(['alpha', 'beta', 'gamma']);
    expect(byName.get('alpha')!.sourceName).toBe('overlay');
    // Override is wholesale: base alpha's references/ do not leak through.
    expect(byName.get('alpha')!.files.map((f) => f.relPath)).toEqual(['SKILL.md']);

    const target = path.join(tmp, 'materialized');
    const written = materializeSkills(target, skills, {
      templateVars: { HARNESS_TEMPLATES_DIR: '/templates' },
    });
    expect(written).toHaveLength(3);
    expect(fs.readFileSync(path.join(target, 'beta', 'SKILL.md'), 'utf8')).toContain('base beta');
    expect(fs.readFileSync(path.join(target, 'alpha', 'SKILL.md'), 'utf8')).toContain(
      'overlay alpha'
    );
  });

  it('substitutes only known vars and clears stale skills on re-materialize', async () => {
    const base = path.join(tmp, 'base');
    makeSkillDir(base, 'alpha', 'uses {{HARNESS_TEMPLATES_DIR}} and {{UNKNOWN_VAR}}');
    const skills = await resolveSkills({ sources: [{ name: 'base' }] }, [
      new DirectorySkillSource('base', base),
    ]);
    const target = path.join(tmp, 'materialized');
    materializeSkills(target, skills, { templateVars: { HARNESS_TEMPLATES_DIR: '/t' } });
    const contents = fs.readFileSync(path.join(target, 'alpha', 'SKILL.md'), 'utf8');
    expect(contents).toContain('/t');
    expect(contents).toContain('{{UNKNOWN_VAR}}');

    fs.mkdirSync(path.join(target, 'stale-skill'), { recursive: true });
    materializeSkills(target, skills, {});
    expect(fs.existsSync(path.join(target, 'stale-skill'))).toBe(false);
  });

  it('pulls in `requires:` dependencies past include filters, transitively', async () => {
    const base = path.join(tmp, 'base');
    makeSkillDir(base, 'workflow', 'workflow body', undefined, ['security']);
    makeSkillDir(base, 'security', 'security body', undefined, ['access-control']);
    makeSkillDir(base, 'access-control', 'ac body');
    makeSkillDir(base, 'unrelated', 'unrelated body');

    const skills = await resolveSkills(
      { sources: [{ name: 'base', include: ['workflow'] }] },
      [new DirectorySkillSource('base', base)]
    );
    expect(skills.map((s) => s.name).sort()).toEqual(['access-control', 'security', 'workflow']);
  });

  it('never resurrects excluded skills and reports missing requires', async () => {
    const base = path.join(tmp, 'base');
    makeSkillDir(base, 'workflow', 'workflow body', undefined, ['security', 'not-shipped']);
    makeSkillDir(base, 'security', 'security body');

    const missing: Array<[string, string]> = [];
    const skills = await resolveSkills(
      { sources: [{ name: 'base', exclude: ['security'] }] },
      [new DirectorySkillSource('base', base)],
      { onMissingRequire: (skill, required) => missing.push([skill, required]) }
    );
    expect(skills.map((s) => s.name)).toEqual(['workflow']);
    expect(missing.sort()).toEqual([
      ['workflow', 'not-shipped'],
      ['workflow', 'security'],
    ]);
  });

  it('resolves unquoted numeric skill names and requires without losing leading zeros', async () => {
    makeSkillDir(tmp, 'workflow', 'workflow body', undefined, ['2026', '007']);
    makeSkillDir(tmp, '2026', 'year');
    makeSkillDir(tmp, '007', 'agent');

    const skills = await resolveSkills(
      { sources: [{ name: 'source', include: ['workflow'] }] },
      [new DirectorySkillSource('source', tmp)]
    );
    expect(skills.map((skill) => skill.name)).toEqual(['workflow', '2026', '007']);
  });

  it('errors on unknown manifest source and missing directory', async () => {
    await expect(
      resolveSkills({ sources: [{ name: 'missing' }] }, [])
    ).rejects.toThrow(/no registered SkillSource/);
    await expect(new DirectorySkillSource('x', path.join(tmp, 'nope')).load()).rejects.toThrow(
      /not found/
    );
  });
});

it('tracks prompt and tool activations and replays a safe summary once after compacting', () => {
  const tracker = createActiveSkillsTracker((name) => ({ description: `<${name}>` }));
  tracker.notePrompt('<skill name="first" location="/a&b/SKILL.md">\nbody\n</skill>\n\nPrompt');
  tracker.noteToolResult('read', { path: 'other/SKILL.md' });
  tracker.noteToolResult('mcp__activate_skill', { name: 'first' });
  tracker.noteToolResult('activate_skill', { name: 'failed' }, false);
  expect([...tracker.getActiveNames()]).toEqual(['first', 'other']);
  tracker.compact();
  expect(tracker.getActiveNames().size).toBe(0);
  const summary = tracker.takeCompactionContext();
  expect(summary).toContain('location="/a&amp;b/SKILL.md"');
  expect(summary).toContain('&lt;other&gt;');
  expect(tracker.takeCompactionContext()).toBe('');
});

import { ExitCode, renderReference } from '@agentic-kit/command';
import { blueprintDefinitionShape, blueprintProblems, BlueprintZod, COLUMN_LIMIT_NODE, expandBlueprintDefaults } from '@agentic-kit/db-tools';
import { OVERRIDE_ENV_VARS, STASH_DIR_ENV } from '@agentic-kit/session';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { commands, createConstructiveCli } from '../src/cli';
import { shellWords } from '../test-utils/shell-words';

const TOPICS = ['environment', 'exit-codes', 'output', 'approval', 'agents', 'rules', 'blueprint-shape', 'files'];

let stash: string;
let project: string;
let env: NodeJS.ProcessEnv;

beforeAll(() => {
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
  env = { ...process.env, CONSTRUCTIVE_STASH_DIR: stash };
  for (const name of OVERRIDE_ENV_VARS) delete env[name];
});

afterAll(() => {
  fs.rmSync(stash, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
});

async function run(argv: string[]): Promise<{ code: number; out: string }> {
  let out = '';
  const stdout = new Writable({ write(chunk, _encoding, done) { out += chunk; done(); } });
  const code = await createConstructiveCli().run(argv, { stdin: new PassThrough(), stdout, stderr: new PassThrough(), env, cwd: project });
  return { code, out };
}

const topics = () => createConstructiveCli().manifest().topics;

describe('constructive help', () => {
  it('has the help topics, in this order', () => {
    expect(topics().map((topic) => topic.name)).toEqual(TOPICS);
  });

  it.each(TOPICS)('prints the topic %s', async (name) => {
    const { code, out } = await run(['help', name, '--json']);
    expect(code).toBe(0);
    const topic = topics().find((item) => item.name === name);
    const { data } = JSON.parse(out);
    expect(data).toMatchObject({ kind: 'topic', name });
    // A terminal shows the Markdown without the fences of its blocks or the backticks of inline code.
    expect(data.text.startsWith(`${topic.summary}\n\n`)).toBe(true);
    expect(data.text).not.toMatch(/`/);
  });

  it('rules says a rule decides for whole rows, and sends a limit on single columns and other table needs to the node list, which it names', async () => {
    const text = JSON.parse((await run(['help', 'rules', '--json'])).out).data.text as string;

    expect(text).toContain(`constructive table nodes ${COLUMN_LIMIT_NODE} shows`);
    expect(text).toMatch(/whole rows/);
    expect(text).toMatch(/constructive table nodes lists/);
  });

  describe('blueprint-shape', () => {
    const shape = blueprintDefinitionShape({ node: '', rule: '' }) as any;
    const keysOf = (properties: Record<string, { format?: string }>) => Object.keys(properties).filter((key) => properties[key].format !== 'uuid');
    const text = async () => JSON.parse((await run(['help', 'blueprint-shape', '--json'])).out).data.text as string;

    it('starts with a blueprint the blueprint JSON Schema takes, before any key', async () => {
      const lines = (await text()).split('\n');
      const start = lines.indexOf('{');
      const example = JSON.parse(lines.slice(start, lines.indexOf('}', start) + 1).join('\n'));
      expect(blueprintProblems(expandBlueprintDefaults(example))).toEqual([]);
      expect(lines.slice(0, start).some((line) => /^ {2}\w+: /.test(line))).toBe(false);
      expect(Buffer.byteLength(lines.slice(0, lines.indexOf('}', start) + 1).join('\n'))).toBeLessThan(2000);
    });

    it('gives each key of a table, a field, a relation (of each type), an index, a constraint and a rule on a line of its own, in under 7.2 KB', async () => {
      const shown = await text();
      const { tables, relations, indexes, unique_constraints: unique } = shape.properties;
      const keys = [
        ...keysOf(tables.items.properties),
        ...keysOf(tables.items.properties.fields.items.properties),
        ...keysOf(tables.items.properties.policies.items.properties),
        ...keysOf(relations.items.properties),
        ...relations.items.allOf.filter((part: any) => part.then?.properties).flatMap((part: any) => keysOf(part.then.properties)),
        ...keysOf(indexes.items.properties),
        ...keysOf(unique.items.properties)
      ];
      for (const key of new Set(keys)) expect(shown).toMatch(new RegExp(`\\n {2}${key.replace('$', '\\$')}: `));
      expect(Buffer.byteLength(shown)).toBeLessThan(7200);
    });

    it('names where the data of a node and of a rule are, and --schema for the exact JSON Schema', async () => {
      const shown = await text();
      for (const words of ['constructive table nodes <type>', 'constructive access types <type>', 'constructive blueprint apply --schema']) expect(shown).toContain(words);
    });
  });

  it('of blueprint apply, in --help and in the root notes, name the blueprint-shape topic before --schema', async () => {
    const { out } = await run(['blueprint', 'apply', '--help']);
    const notes = createConstructiveCli().manifest().notes.filter((note) => note.includes('blueprint-shape'));
    for (const words of [out, ...notes]) {
      expect(words).toContain('constructive help blueprint-shape');
      expect(words.indexOf('blueprint-shape')).toBeLessThan(words.indexOf('--schema'));
    }
    expect(notes).toHaveLength(1);
  });

  it('of blueprint apply --schema give the example of a definition before its keys', async () => {
    const { out } = await run(['blueprint', 'apply', '--schema', '--json']);
    const keys = Object.keys(JSON.parse(out).input.properties.definition);
    expect(keys.indexOf('examples')).toBeGreaterThanOrEqual(0);
    expect(keys.indexOf('examples')).toBeLessThan(keys.indexOf('properties'));
  });

  it.each([[['db', 'create']], [['access', 'types']], [['agent']]])('prints for %j the page that --help prints', async (words) => {
    const help = await run([...words, '--help']);
    const { code, out } = await run(['help', ...words, '--json']);
    expect(code).toBe(0);
    expect(JSON.parse(out).data.text).toBe(help.out);
  });

  it.each([
    [['agnets'], ['agents']],
    [['exit-code'], ['exit-codes']],
    [['db', 'craete'], ['db create']]
  ])('refuses %j with exit 2, naming the nearest command or topic', async (words, suggestions) => {
    const { code, out } = await run(['help', ...words, '--json']);
    expect(code).toBe(2);
    const { error, meta } = JSON.parse(out);
    expect(error.code).toBe('unknown-topic');
    expect(error.details.suggestions).toEqual(suggestions);
    expect(meta.next[0].argv).toEqual(['constructive', 'help']);
  });

  it('names in its topics only flags that the CLI has', () => {
    const { globals, commands: entries } = createConstructiveCli().manifest();
    const flags = new Set([globals, ...entries.map((entry) => entry.input)].flatMap((schema) =>
      Object.entries(schema?.properties ?? {}).flatMap(([property, shape]) => {
        const flag = property.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase();
        return (shape as { type?: string }).type === 'boolean' ? [`--${flag}`, `--no-${flag}`] : [`--${flag}`];
      })));
    // The skills CLI's own command, which the agents topic quotes, has flags of its own.
    const named = topics().flatMap((topic): string[] => topic.body.replace(/`npx [^`]*`/g, '').match(/(?<![\w-])--[a-z][a-z-]*/g) ?? []);
    expect(named.filter((flag) => !flags.has(flag))).toEqual([]);
  });

  it.each([
    ['signed-out', 4],
    ['no-backend', 4],
    ['step-up-required', 4],
    ['app-signed-out', 4],
    ['invalid-input', 2],
    ['not-bound', 1]
  ])('says in the exit-codes topic that the tool code %s exits %d, as a command with it does', (name, exit) => {
    const body = topics().find((topic) => topic.name === 'exit-codes').body;
    expect(body).toMatch(new RegExp(`^- \`${name}\` \\(exit ${exit}\\): `, 'm'));
  });

  it.each(Object.values(ExitCode))('lists exit %d in the table of the exit-codes topic', (exit) => {
    expect(topics().find((topic) => topic.name === 'exit-codes').body).toMatch(new RegExp(`^${exit} {2,}\\S`, 'm'));
  });

  it.each([...OVERRIDE_ENV_VARS, STASH_DIR_ENV])('names %s in the environment topic', (variable) => {
    expect(topics().find((topic) => topic.name === 'environment').body).toContain(variable);
  });
});

describe('the reference', () => {
  const reference = renderReference(createConstructiveCli().manifest());

  it.each([...commands.filter((command) => !command.hidden).map((command) => command.name), 'help'])('has the command %s', (name) => {
    expect(reference).toContain(`\n### ${name}\n`);
  });

  it.each(TOPICS)('has the topic %s', (name) => {
    expect(reference).toContain(topics().find((topic) => topic.name === name).body);
  });
});

describe('the man page', () => {
  const PACKAGE = path.resolve(__dirname, '..');

  it('is the reference in roff, with every section, and cnc is the same page', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-man-'));
    try {
      execFileSync('node', [path.join(PACKAGE, 'scripts', 'man.mjs'), out], { cwd: PACKAGE });
      const page = fs.readFileSync(path.join(out, 'constructive.1'), 'utf8');
      const { version } = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'package.json'), 'utf8'));
      expect(page).toMatch(new RegExp(`^\\.TH "CONSTRUCTIVE" "1" "\\d{4}-\\d{2}-\\d{2}" "constructive ${version.replace(/\./g, '\\.')}" "Constructive CLI"\n`));
      expect(page.match(/^\.SH .+$/gm)).toEqual(
        ['NAME', 'SYNOPSIS', 'DESCRIPTION', 'GLOBAL FLAGS', 'COMMANDS', 'OUTPUT', 'APPROVAL', 'AGENTS', 'RULES', 'BLUEPRINT SHAPE', 'EXIT STATUS', 'ENVIRONMENT', 'FILES', 'SEE ALSO'].map((name) => `.SH "${name}"`)
      );
      expect(page).toContain('\n.SS "db create"\n');
      // remark-man opens a nested list with ".RS 4" and ends it with ".RE 0", which closes every inset, so lists stay flat.
      expect(page).not.toMatch(/^\.RS 4$/m);
      expect(fs.readFileSync(path.join(out, 'cnc.1'), 'utf8')).toBe('.so man1/constructive.1\n');
      const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'package.json'), 'utf8'));
      expect([...pkg.man].sort()).toEqual(Object.keys(pkg.bin).sort().map((name) => `./man/${name}.1`));
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('the examples of the help', () => {
  const examples = createConstructiveCli().manifest().commands.flatMap((command) => (command.examples ?? []).map((example) => [command.name, example.command]));

  it.each(examples)('%s: %s is a command line this CLI takes', async (_name, line) => {
    // What comes before the last pipe only feeds stdin; the words after it are the CLI's.
    const words = shellWords(line.slice(line.lastIndexOf('|') + 1));
    expect(words[0]).toBe('constructive');
    expect(await run([...words.slice(1), '--help'])).toMatchObject({ code: 0 });
  });

  it('of records list use --fields, which its help names outside the examples as a global flag', async () => {
    const { out } = await run(['records', 'list', '--help']);
    const [beforeExamples, afterExamples] = out.split('Examples:');
    expect(afterExamples).toContain('--fields id,title');
    expect(`${beforeExamples}${afterExamples.slice(afterExamples.indexOf('Notes:'))}`).toContain('--fields is a global flag');
  });

  it('of blueprint apply hold a complete blueprint of two new tables that link, which the blueprint JSON Schema takes', () => {
    const blueprint = createConstructiveCli().manifest().commands.find((command) => command.name === 'blueprint apply');
    const words = shellWords(blueprint?.examples?.find((example) => example.command.includes('--definition'))?.command ?? '');
    expect(words).toEqual(expect.arrayContaining(['--name', '--description', '--definition']));
    const flag = (name: string) => words[words.indexOf(name) + 1];
    const definition = JSON.parse(flag('--definition'));
    expect(BlueprintZod.safeParse({ name: flag('--name'), description: flag('--description'), definition }).success).toBe(true);
    expect(blueprintProblems(expandBlueprintDefaults(definition))).toEqual([]);
    expect(definition.tables).toHaveLength(2);
    expect(definition.relations).toEqual([expect.objectContaining({ $type: 'RelationBelongsTo', is_required: true })]);
  });
});

describe('did you mean', () => {
  const suggested = async (argv: string[]): Promise<string[]> => JSON.parse((await run([...argv, '--json'])).out).error.details.suggestions;

  it.each([
    [['access', 'show', 'tasks'], ['access explain']],
    [['access', 'list'], ['access explain']],
    [['db', 'ls'], ['db list']],
    [['table', 'rm', 'tasks'], ['table delete']],
    [['context', 'switch', 'prod'], ['context use']],
    [['records', 'create', 'tasks'], ['records add']],
    [['records', 'get', 'tasks'], ['records list']],
    [['field', 'rename', 'tasks', 'title'], ['field update']],
    [['signin'], ['login']],
    [['me'], ['whoami']],
    [['auth'], ['whoami', 'login', 'logout']],
    [['mc'], ['mcp']]
  ])('%j suggests %j', async (argv, expected) => {
    expect(await suggested(argv)).toEqual(expected);
  });

  it.each([
    [['login', '--password', 'x'], ['--password-stdin']],
    [['db', 'list', '--profile', 'x'], ['--context']],
    [['field', 'add', 'tasks', 'notes', '--type', 'text', '--required'], ['--is-required']],
    [['records', 'delete', 'tasks', '--id', '1'], ['--rows']],
    [['version'], ['--version']]
  ])('%j suggests the flag %j', async (argv, expected) => {
    expect(await suggested(argv)).toEqual(expected);
  });
});

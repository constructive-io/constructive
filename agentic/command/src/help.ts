import { alignColumns } from '@agentic-kit/harness';

import { FlagDef, FlagKind, flagKind, FlagTable, kebabCase, LAYER_FLAGS, orList } from './input';
import type { CliConfig, CliManifest, CommandDefinition, CommandManifest, Effect, HelpTopic, JSONSchema, JSONSchemaType, ReferenceSection } from './types';

/** What help and the manifest show of a command: its input and output as JSON Schema, made once from zod. */
export interface Shown {
  input?: JSONSchema;
  output?: JSONSchema;
  table: FlagTable;
}

export type ShownOf = (command: CommandDefinition) => Shown;

/** What help shows of a flag: a FlagDef has it, and so does each property of an input schema in the manifest. */
type ShownFlag = Pick<FlagDef, 'property' | 'flag' | 'schema' | 'kind' | 'required'>;

/** What tells the kinds of command apart, the same on a definition and on its manifest entry. */
interface KindFacts {
  effect: Effect;
  passthrough?: unknown;
  immediate?: unknown;
  stdout?: unknown;
}

const visible = (config: CliConfig): CommandDefinition[] => config.commands.filter((command) => !command.hidden);

const positionalsOf = (command: CommandDefinition): string[] => ('passthrough' in command ? [] : command.positionals ?? []);

const inputFlags = (table: FlagTable): FlagDef[] => table.flags.filter((def) => def.scope === 'input');

/** The flags of a JSON Schema object in the manifest, as the flag table of the command would read them. */
function flagsOfSchema(schema: JSONSchema | undefined): ShownFlag[] {
  const required = new Set(schema?.required ?? []);
  return Object.entries(schema?.properties ?? {}).map(([property, json]) => ({
    property,
    flag: kebabCase(property),
    schema: json,
    kind: flagKind(json),
    required: required.has(property)
  }));
}

/** The layer's short forms, from the flags that declare one: "`-y` is `--yes`". */
const shortForms = (): string[] =>
  Object.entries(LAYER_FLAGS.properties ?? {}).flatMap(([property, schema]) =>
    schema['x-short'] ? [`\`-${schema['x-short']}\` is \`--${kebabCase(property)}\``] : []);

/** What every CLI of this layer tells its agents, after the CLI's own notes. */
const layerNotes = (name: string): string[] => [
  'A change (write or destructive) shows its plan and its id with --dry-run. On the person\'s terminal a write applies at once, and a destructive change, or one made for an agent, asks first. ' +
    'With --json, --no-input, CI, an agent variable or no terminal, a non-destructive write stops with exit 3 and the plan: ' +
    'show the plan to the person, then run the next step, --approve <id> (it applies only while the plan is the same, and otherwise stops with plan-changed and the new plan), or --yes for a non-destructive write. ' +
    'A destructive change (or a plan with a high-severity finding) stops with exit 4 (person-required) and requires a person at an interactive terminal. ' +
    'A command marked "at once" changes as soon as it runs, and refuses --dry-run; one that takes its own flags, or serves on stdio, has no plan either.',
  `Run "${name} --llms" for a command index, and "${name} <command> --schema" for the JSON Schema of a command.`
];

function columns(rows: Array<[string, string]>): string[] {
  const width = Math.min(Math.max(0, ...rows.map(([left]) => left.length)), 32);
  return rows.map(([left, right]) => (right ? `  ${left.padEnd(width)}  ${right}` : `  ${left}`));
}

const TYPE_WORDS: Partial<Record<JSONSchemaType, string>> = { string: 'text', integer: 'integer', number: 'number', boolean: 'boolean' };
const TYPE_NAMES: Partial<Record<JSONSchemaType, string>> = { integer: 'an integer', number: 'a number', boolean: 'a boolean', null: 'null' };

/** How a flag of several scalar types tells text from the other types, when it takes text. */
function scalarsFact(types: readonly JSONSchemaType[]): string | undefined {
  const others = types.filter((type) => type !== 'string');
  if (!types.includes('string')) return undefined;
  const example = others.some((type) => type === 'number' || type === 'integer') ? '0' : others.includes('boolean') ? 'true' : 'null';
  return `JSON of ${orList(others.map((type) => TYPE_NAMES[type]))} is that value, other words are text; give the text ${example} as '"${example}"'`;
}

function placeholder(kind: FlagKind | { kind: 'json'; text: boolean }): string {
  switch (kind.kind) {
  case 'boolean':
    return '';
  case 'scalar':
    return ` <${kind.type}>`;
  case 'scalars':
    return ` <${kind.types.flatMap((type): string[] => (TYPE_WORDS[type] ? [TYPE_WORDS[type]] : [])).join('|')}>`;
  case 'enum':
    return ` <${kind.values.map(String).join('|')}>`;
  case 'list':
    return `${placeholder(kind.item)}...`;
  case 'json':
    if ('text' in kind && kind.text) return ' <text|json|@file>';
    return ' <json|@file>';
  }
}

/** A list in the last positional takes every argument left. */
const takesRest = (def: ShownFlag, positionals: readonly string[]): boolean =>
  def.kind.kind === 'list' && positionals[positionals.length - 1] === def.property;

function flagRow(def: ShownFlag, positionals: readonly string[]): [string, string] {
  const facts: string[] = [];
  const argument = positionals.indexOf(def.property);
  if (def.required) facts.push('required');
  if (argument >= 0 && takesRest(def, positionals)) facts.push(argument === 0 ? 'or the arguments' : `or arguments ${argument + 1} and on`);
  else if (argument >= 0) facts.push(`or argument ${argument + 1}`);
  if (def.kind.kind === 'list') facts.push('repeatable');
  const textNote = def.kind.kind === 'scalars' ? scalarsFact(def.kind.types) : undefined;
  if (textNote) facts.push(textNote);
  if (def.schema.default !== undefined) facts.push(`default: ${JSON.stringify(def.schema.default)}`);
  const description = [def.schema.description, facts.length ? `(${facts.join(', ')})` : ''].filter(Boolean).join(' ');
  const short = def.schema['x-short'];
  return [`${short ? `-${short}, ` : ''}--${def.flag}${placeholder(def.kind)}`, description];
}

function argumentsOf(positionals: readonly string[], flags: ShownFlag[]): string {
  return positionals
    .map((name) => {
      const def = flags.find((flag) => flag.property === name);
      const word = takesRest(def, positionals) ? `${def.flag}...` : def.flag;
      return def.required ? ` <${word}>` : ` [${word}]`;
    })
    .join('');
}

/** For example `read`, `destructive`, or `write, takes its own flags`. */
function effectLabel(command: KindFacts): string {
  if (command.passthrough) return `${command.effect}, takes its own flags`;
  if (command.stdout === 'reserved') return `${command.effect}, serves on stdio`;
  if (command.immediate) return `${command.effect}, at once`;
  return command.effect;
}

/** The effect column of a command list: blank for a read, so the commands that change something stand out. */
function effectColumn(command: KindFacts): string {
  if (command.passthrough) return 'own flags';
  if (command.stdout === 'reserved') return 'stdio';
  if (command.immediate) return 'at once';
  return command.effect === 'read' ? '' : command.effect;
}

/** The narrowest summary column beside the effect column; below it the effect follows the summary in parentheses. */
const MIN_SUMMARY_WIDTH = 20;

/**
 * Rows of a name, a summary and an effect in aligned columns. On a terminal narrower than the longest row, each summary
 * wraps inside one column, so the effect column stays apart from it.
 */
function effectRows(rows: Array<[string, string, string]>, width?: number): string[] {
  const nameWidth = Math.max(0, ...rows.map(([name]) => name.length));
  const effectWidth = Math.max(0, ...rows.map(([, , effect]) => effect.length));
  const indent = ' '.repeat(2 + nameWidth + 2);
  const room = width ? width - indent.length - (effectWidth ? effectWidth + 2 : 0) : Infinity;
  if (rows.every(([, summary]) => summary.length <= room)) return alignColumns(rows).map((line) => `  ${line}`);
  if (room < MIN_SUMMARY_WIDTH) {
    return rows.flatMap(([name, summary, effect]) => fill(`${summary}${effect ? ` (${effect})` : ''}`.split(' '), `  ${name.padEnd(nameWidth)}  `, indent, width));
  }
  return rows.flatMap(([name, summary, effect]) => {
    const [first, ...rest] = fill(summary.split(' '), '', '', room);
    return [`  ${name.padEnd(nameWidth)}  ${effect ? `${first.padEnd(room)}  ${effect}` : first}`, ...rest.map((text) => indent + text)];
  });
}

const commandRows = (commands: CommandDefinition[], width?: number): string[] =>
  effectRows(commands.map((command) => [command.name, command.summary, effectColumn(command)]), width);

/**
 * One row per first word: a command as itself, a group of one command as that command, and any other group as the
 * words of its commands, so the root help fits one screen and names every command.
 */
function firstWordRows(commands: CommandDefinition[], width?: number): string[] {
  const firsts = [...new Set(commands.map((command) => command.name.split(' ')[0]))];
  return effectRows(firsts.map((first): [string, string, string] => {
    const members = commands.filter((command) => command.name === first || command.name.startsWith(`${first} `));
    if (members.length === 1) return [members[0].name, members[0].summary, effectColumn(members[0])];
    const bare = members.find((command) => command.name === first);
    const words = [...new Set(members.filter((command) => command.name !== first).map((command) => command.name.split(' ')[1]))];
    if (bare) return [first, `${bare.summary} (subcommands: ${words.join(', ')})`, effectColumn(bare)];
    return [first, words.join(', '), ''];
  }), width);
}

const EFFECT_LEGEND =
  'On your terminal a "write" applies at once, and a "destructive" change, or any change made for an agent, shows its plan and asks first. ' +
  'With --json, --no-input, CI, an agent variable or no terminal, a non-destructive "write" stops with exit 3 and its plan unless --approve <id> or --yes approves it, ' +
  'while a "destructive" change (or a plan with a high-severity finding) stops with exit 4 (person-required) and requires a person at an interactive terminal. ' +
  '"at once" commands change without a plan.';

/** A row of columns goes on under its second column, a list item under its text, and any other line at its indent. */
function hangOf(line: string): { head: string; rest: string } {
  const row = /^( *\S+(?: \S+)*? {2,})(?=\S)/.exec(line) ?? /^( *- )/.exec(line) ?? /^( *)/.exec(line);
  return { head: row[1], rest: line.slice(row[1].length) };
}

/** The words of a command line: split at the spaces outside quotes, so that each is whole. */
function shellChunks(line: string): string[] {
  const chunks: string[] = [];
  let current = '';
  let quote: string | undefined;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === '\\' && quote !== "'") {
      current += char + (line[index + 1] ?? '');
      index++;
      continue;
    }
    if (quote ? char === quote : char === "'" || char === '"') quote = quote ? undefined : char;
    if (char === ' ' && !quote) {
      if (current) chunks.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  return current ? [...chunks, current] : chunks;
}

/** `words` filled into lines of at most `width` columns: the first starts with `head`, the others with `indent`. */
function fill(words: string[], head: string, indent: string, width: number, joint = ''): string[] {
  const lines: string[] = [];
  let current = head;
  let empty = true;
  for (const word of words) {
    if (!empty && current.length + 1 + word.length + joint.length > width) {
      lines.push(current + joint);
      current = indent;
      empty = true;
    }
    current = empty ? current + word : `${current} ${word}`;
    empty = false;
  }
  return [...lines, current];
}

/** A line of a command, as the shell reads it: broken between words, each line but the last ending in a backslash. */
const fitCommand = (line: string, width: number): string[] => {
  const indent = /^ */.exec(line)[0];
  // Deeper than the description under an example, so a continued command does not read as one.
  return fill(shellChunks(line.slice(indent.length)), indent, `${indent}      `, width, ' \\');
};

/** Any other line: a row of columns goes on under its second column, and a first column wider than half the terminal gets a line of its own. */
function fitText(line: string, width: number): string[] {
  const { head, rest } = hangOf(line);
  const words = rest.split(' ').filter(Boolean);
  if (head.length <= width / 2) return fill(words, head, ' '.repeat(head.length), width);
  const indent = ' '.repeat(/^ */.exec(head)[0].length + 4);
  return [head.trimEnd(), ...fill(words, indent, indent, width)];
}

/**
 * Lines fitted to a terminal `width` columns wide, broken at spaces. A command line (`command`) breaks as the shell
 * reads it, so it still pastes as one command; a word longer than the line stays whole.
 */
export function fitWidth(lines: string[], width: number | undefined, command: (line: string) => boolean = () => false): string[] {
  if (!width) return lines;
  return lines.flatMap((line) => (line.length <= width ? [line] : command(line) ? fitCommand(line, width) : fitText(line, width)));
}

const page = (lines: string[], width?: number, command?: (line: string) => boolean): string => `${fitWidth(lines, width, command).join('\n')}\n`;

export function rootHelp(config: CliConfig, table: FlagTable, width?: number): string {
  const lines = [`${config.name} ${config.version}`];
  if (config.description) lines.push(config.description);
  const start = config.start ?? [`Agents: run "${config.name} --llms" for the command index and the notes for agents.`];
  lines.push(
    '',
    'Start here:',
    ...start.map((line) => `  ${line}`),
    '',
    'Usage:',
    `  ${config.name} <command> [flags]`,
    '',
    'Commands:',
    ...firstWordRows(visible(config), width),
    '',
    `Run "${config.name} <group> --help" for the commands of a group, and "${config.name} <command> --help" for the flags of a command.`,
    EFFECT_LEGEND
  );
  if (config.topics?.length) {
    lines.push('', 'Help topics:', ...columns(config.topics.map((topic) => [topic.name, topic.summary])), '', `Run "${config.name} help <topic>" to read one.`);
  }
  lines.push('', 'Global flags:', ...columns(table.flags.map((def) => flagRow(def, []))));
  return page(lines, width);
}

export function groupHelp(config: CliConfig, group: string, width?: number): string {
  const commands = visible(config).filter((command) => command.name.startsWith(`${group} `));
  const lines = [
    'Usage:',
    `  ${config.name} ${group} <command> [flags]`,
    '',
    'Commands:',
    ...commandRows(commands, width),
    '',
    EFFECT_LEGEND,
    `Run "${config.name} ${group} <command> --help" for the flags of a command.`
  ];
  return page(lines, width);
}

export function commandHelp(config: CliConfig, command: CommandDefinition, { table }: Shown, width?: number): string {
  const positionals = positionalsOf(command);
  const flags = inputFlags(table);
  const usage = `${config.name} ${command.name}`;
  const lines = [`${usage}: ${command.summary}`, `Effect: ${effectLabel(command)}`];
  if (command.description) lines.push('', command.description);
  if ('passthrough' in command) {
    lines.push('', 'Usage:', `  ${usage} [its own flags]`, '', `Run "${usage} --help" for its own flags.`);
  } else {
    lines.push('', 'Usage:', `  ${usage}${argumentsOf(positionals, flags)}${flags.length ? ' [flags]' : ''}`);
  }
  if (flags.length) lines.push('', 'Flags:', ...columns(flags.map((def) => flagRow(def, positionals))));
  lines.push('', `Global flags: ${config.name} --help`);
  if (command.examples?.length) {
    lines.push('', 'Examples:');
    for (const example of command.examples) {
      lines.push(`  ${example.command}`);
      if (example.description) lines.push(`      ${example.description}`);
    }
  }
  if (command.notes?.length) lines.push('', 'Notes:', ...command.notes.map((note) => `  - ${note}`));
  const examples = new Set((command.examples ?? []).map((example) => `  ${example.command}`));
  return page(lines, width, (line) => examples.has(line));
}

const FENCE = /^ {0,3}```/;

/** A topic as a terminal shows it: its Markdown without the fence lines of its code blocks or the backticks of inline code. */
export function topicPage(topic: HelpTopic, name: string, width?: number): string {
  let fenced = false;
  const lines = topic.body.split('\n').flatMap((line) => {
    if (FENCE.test(line)) {
      fenced = !fenced;
      return [];
    }
    return [{ text: line.replace(/`([^`\n]+)`/g, '$1'), code: fenced }];
  });
  // Only a line of code that runs the CLI breaks as the shell reads it; JSON, a diagram or a table row wraps as text.
  const commands = new Set(lines.filter((line) => line.code && line.text.trimStart().startsWith(`${name} `)).map((line) => line.text));
  return page([topic.summary, '', ...lines.map((line) => line.text)], width, (line) => commands.has(line));
}

export function commandSchema(command: CommandDefinition, shown: Shown) {
  return {
    name: command.name,
    summary: command.summary,
    effect: command.effect,
    positionals: positionalsOf(command),
    input: shown.input,
    output: shown.output
  };
}

export function llmsIndex(config: CliConfig, shownOf: ShownOf): string {
  const lines = [`# ${config.name}`, ''];
  if (config.description) lines.push(config.description, '');
  const ownOutput = visible(config).filter((command) => 'passthrough' in command || 'serve' in command).map((command) => `\`${config.name} ${command.name}\``);
  const own = ownOutput.length ? ` (but ${orList(ownOutput, 'and')}, which print their own output)` : '';
  lines.push(
    `Version ${config.version}. Run \`${config.name} <command> --schema\` for the JSON Schema of a command's input, and of its output when it declares one, ` +
      `and \`${config.name} --llms --json\` for the full manifest. A command prints text; with --json, a command${own} prints one JSON envelope: ` +
      '`{"ok":true,"data":...}` or `{"ok":false,"error":{"code":...,"message":...}}`. ' +
      'With --json, CI, an agent variable or no terminal, a non-destructive write stops with exit 3, its plan in `error.details.plan` and its id in `error.details.planId`: ' +
      '`--approve <id>` applies that plan only, and `--yes` applies a non-destructive write without a prompt. ' +
      'A destructive change (or a plan with a high-severity finding) stops with exit 4 (`person-required`) and requires a person at an interactive terminal. ' +
      `Short forms: ${orList(shortForms(), 'and')}.`,
    '',
    '## Commands',
    '',
    ...visible(config).map((command) =>
      `- \`${config.name} ${command.name}${argumentsOf(positionalsOf(command), inputFlags(shownOf(command).table))}\` (${effectLabel(command)}): ${command.summary}`)
  );
  if (config.topics?.length) lines.push('', '## Help topics', '', ...config.topics.map((topic) => `- \`${config.name} help ${topic.name}\`: ${topic.summary}`));
  if (config.notes?.length) lines.push('', '## Notes', '', ...config.notes.map((note) => `- ${note}`));
  return `${lines.join('\n')}\n`;
}

export function buildManifest(config: CliConfig, globals: JSONSchema | undefined, shownOf: ShownOf): CliManifest {
  return {
    name: config.name,
    version: config.version,
    description: config.description,
    notes: config.notes ?? [],
    globals: {
      type: 'object',
      properties: { ...globals?.properties, ...LAYER_FLAGS.properties },
      ...(globals?.required?.length ? { required: globals.required } : {})
    },
    commands: visible(config).map((command) => {
      const shown = shownOf(command);
      return {
        name: command.name,
        summary: command.summary,
        description: command.description,
        effect: command.effect,
        positionals: positionalsOf(command),
        input: shown.input,
        output: shown.output,
        examples: command.examples ?? [],
        notes: command.notes ?? [],
        ...('passthrough' in command ? { passthrough: true as const } : {}),
        ...('immediate' in command ? { immediate: true as const } : {}),
        ...('serve' in command ? { stdout: 'reserved' as const } : {})
      };
    }),
    topics: config.topics ?? []
  };
}

/** The sections a reference ends with, in order, each filled by the topic that names it. */
const REFERENCE_SECTIONS: readonly ReferenceSection[] = ['EXIT STATUS', 'ENVIRONMENT', 'FILES'];

/** Plain text as Markdown that reads back as the same text: each character Markdown could read as syntax is escaped. */
const md = (text: string): string => text.replace(/[\\`*_[\]<>#|~&]/g, '\\$&');

const sentence = (text: string): string => (/[.!?:]$/.test(text) ? text : `${text}.`);

const bullets = (items: string[]): string => items.map((item) => `- ${item}`).join('\n');

const flagItems = (flags: ShownFlag[], positionals: readonly string[]): string =>
  bullets(flags.map((def) => flagRow(def, positionals)).map(([left, right]) => (right ? `\`${left}\`: ${md(right)}` : `\`${left}\``)));

function commandSection(cli: string, command: CommandManifest): string[] {
  const usage = `${cli} ${command.name}`;
  const flags = flagsOfSchema(command.input);
  const blocks = [`### ${command.name}`];
  if (command.passthrough) {
    blocks.push(`\`${usage} [its own flags]\``, `${md(sentence(command.summary))} Effect: ${effectLabel(command)}. Run \`${usage} --help\` for its own flags.`);
  } else {
    blocks.push(`\`${usage}${argumentsOf(command.positionals, flags)}${flags.length ? ' [flags]' : ''}\``, `${md(sentence(command.summary))} Effect: ${effectLabel(command)}.`);
  }
  if (command.description) blocks.push(md(command.description));
  if (flags.length) blocks.push('Flags:', flagItems(flags, command.positionals));
  if (command.examples.length) {
    const lines = command.examples.flatMap((example) => [...(example.description ? [`# ${example.description}`] : []), example.command]);
    blocks.push('Examples:', ['```', ...lines, '```'].join('\n'));
  }
  if (command.notes.length) blocks.push('Notes:', bullets(command.notes.map(md)));
  return blocks;
}

const topicSection = (heading: string, topic: HelpTopic): string[] => [`## ${heading}`, md(sentence(topic.summary)), topic.body];

/**
 * The manifest as one Markdown reference, in the shape of a manual page: the name, the synopsis, the description, the
 * global flags, every command, every topic as a section of its own, then exit status, environment and files (each
 * from the topic that fills it), and the commands that print the same facts. A man page is this text through a
 * Markdown-to-roff converter.
 */
export function renderReference(manifest: CliManifest): string {
  const { name } = manifest;
  const description = manifest.description ?? `The ${name} command line`;
  const ownSections = manifest.topics.filter((topic) => !topic.section);
  const blocks = [
    `# ${name}(1) -- ${md(description)}`,
    '## SYNOPSIS',
    `\`${name} <command> [flags]\``,
    `\`${name} help [<command> | <topic>]\``,
    '## DESCRIPTION',
    md(description),
    `This reference is for version ${md(manifest.version)}. Notes for agents:`,
    bullets([...manifest.notes, ...layerNotes(name)].map(md)),
    '## GLOBAL FLAGS',
    'Every command takes these flags, except one that takes its own flags.',
    flagItems(flagsOfSchema(manifest.globals), []),
    '## COMMANDS',
    ...manifest.commands.flatMap((command) => commandSection(name, command)),
    ...ownSections.flatMap((topic) => topicSection(topic.name.toUpperCase().replace(/-/g, ' '), topic)),
    ...REFERENCE_SECTIONS.flatMap((section) => manifest.topics.filter((topic) => topic.section === section).flatMap((topic) => topicSection(section, topic))),
    '## SEE ALSO',
    bullets([
      `\`${name} help <topic>\` prints a topic, and \`${name} help <command>\` the help of a command.`,
      `\`${name} <command> --schema\` prints the JSON Schema of a command's input, and of its output when it declares one.`,
      `\`${name} --llms\` prints a command index for agents, and \`${name} --llms --json\` the manifest this reference is made from.`
    ])
  ];
  return `${blocks.join('\n\n')}\n`;
}

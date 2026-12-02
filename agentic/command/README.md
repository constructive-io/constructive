# @agentic-kit/command

The typed command layer of the Constructive CLI, and the binding of a `HarnessTool` from `@agentic-kit/harness` to a command. A command's input is a zod object; help, `--schema` and `--llms` print JSON Schema made from it, and the layer parses the input with it once. `inquirerer` stays the prompt library: the layer asks for missing input, and for the approval of a change, through its prompts.

```ts
import { createCli, toCliCommands, toolCommand } from '@agentic-kit/command';
import { constructiveGateDeps, deleteTableTool, describeSchemaTool } from '@agentic-kit/db-tools';
import { createConstructiveGatePolicy } from '@agentic-kit/harness';
import { z } from 'zod';

const commands = toCliCommands([
  toolCommand(describeSchemaTool, { name: 'schema show' }),
  toolCommand(deleteTableTool, { name: 'table delete', positionals: ['table_name'] })
], { gate: createConstructiveGatePolicy(constructiveGateDeps()) });

createCli({
  name: 'constructive',
  version,
  globals: z.object({ context: z.string().optional().meta({ description: 'The backend context to use', 'x-carry': true }) }),
  commands
})
  .run()
  .then((code) => {
    process.exitCode = code;
  });
```

## Five kinds of command

- **A read** (`effect: 'read'`, `run(input, ctx)`): the layer runs it at once. `--dry-run` and `--yes` mean nothing to it, and it refuses `--approve`, since it has no plan.
- **A change** (`effect: 'write' | 'destructive'`, `plan(input, ctx)` and `apply(input, planned, ctx)`): the layer calls `plan`, then decides from the run alone. Every plan has an id (`approvalId` of `@agentic-kit/harness`): a hash of the command, its input and global flags without their `x-delivery` parts, the directory and the plan. `--dry-run` returns `{ applied: false, plan, planId }` with the same command and `--approve <id>` as the next step. `--approve <id>` applies the change only while the new plan has that id; otherwise it stops with `plan-changed`, exit 3 and the new plan. `--yes` or `-y` approves any plan, for a script that shows no plan to anyone. On the person's terminal (stdin and stderr are terminals, and no `--json`, `--no-input`, `CI` or agent variable such as `CLAUDECODE` or `AI_AGENT`), a `write` applies at once and prints a receipt, and a `destructive` change, or one the CLI's `actsForAgent(globals)` says an agent makes, shows the plan on stderr and asks (y/N); a no, Ctrl-C or the end of the input is `cancelled`, exit 130, "Canceled.". Anything else stops with `approval-required`, exit 3, `userActionRequired`, the plan in `error.details.plan`, its id in `error.details.planId` and the `--approve <id>` step, whose `when` says to run it only after a person approves the plan. `apply` runs only after one of those approvals. `--approve` goes with neither `--yes` nor `--dry-run`. `plan` returns `{ plan: ConfirmPrompt, needs?: string[], ...state }`: the layer prints only `plan`, and hands the whole value to `apply`, so a change applies exactly what was approved. `needs` are the flags that the run that applies the plan must add when it has no terminal (`--password-stdin` for a password that a terminal would ask for): on a run with no terminal, the layer adds them to the `--approve` step after `--dry-run` and after exit 3. Mark such an input `x-delivery`, so the step that adds it still applies the approved plan. A `plan` that throws stops the run with its error, under `--dry-run` too.
- **A change that runs at once** (`effect: 'write'`, `immediate: true`, `run(input, ctx)`): a change the person makes to their own local session (sign in, sign out, choose a context), or one that only narrows access. It runs as it is, with no `--yes` and no prompt, and refuses `--dry-run` (`dry-run-unsupported`) and `--approve`. A CLI keeps the list of these short and fixed.
- **A server** (`stdout: 'reserved'`, `serve(input, ctx)`): it speaks a protocol on stdin and stdout, and its client approves each change made through it, so the layer refuses `--dry-run` (`dry-run-unsupported`), and `--yes` and `--approve` (`invalid-input`). Its results, errors and warnings go to stderr. `effect` is the strongest effect its client can reach.
- **A passthrough** (`passthrough(argv, ctx)`): it keeps its own flags, so it gets every word after the command path, parsed by `parseArgv`, and the layer reads none of them.

`createCli` checks the kind of every command at start-up: a change with a `run` and no `immediate: true`, or without `plan` and `apply`, is a definition error, and only a write can run at once, so no change skips the approval by accident.

Which approval flags each kind takes is one table, so every kind names every flag:

| Kind | `--dry-run` | `--yes` | `--approve <id>` |
| --- | --- | --- | --- |
| read | means nothing | means nothing | refused |
| change | shows the plan | approves any plan | applies that plan only |
| at once | refused | means nothing | refused |
| server | refused | refused | refused |
| passthrough | its own flag | its own flag | its own flag |

A run has two phases: it reads its input (flags, `--input`, stdin, prompts), then it runs the command. SIGINT in the first phase stops the run before the command starts; in the second it aborts `ctx.signal`, waits up to 2 s for the command to settle, and reports `interrupted`, exit 130, either way. A change interrupted while it was planned is never applied.

## The input

- Each property of the zod object is a flag, in kebab-case, snake_case or camelCase. `--no-<flag>` sets a boolean to false. An unknown flag is `unknown-flag`, exit 2, with the nearest flags.
- Values are coerced by the JSON Schema type of the property: string, number, integer, boolean and enum. A list of scalars takes a repeated flag or a JSON array. Anything else takes JSON text or `@path`. `--input <json|@path|->` gives the whole input, and flags override its keys.
- `positionals` name the properties that the arguments fill, in order. When the last one is a list, it takes every argument left.
- Missing required input is asked for on a terminal (an enum as a list, a boolean as a confirm), and is `missing-input`, exit 2, anywhere else. The layer never reads stdin for a run that cannot prompt.
- The one null rule: `null` for an optional key reads as "not given" where the key's schema does not take null, at any depth, in objects and in list items alike, with the union branch that applies. Then zod parses the input once. A failure is `invalid-input`, exit 2: it names the flag (or `--input`, or the argument) and the path in it, the nearest allowed key or enum value, and lists every issue in `error.details.issues`. It never quotes a value.
- A secret is never a flag or an `--input` value: argv shows in the process list and in the shell history. A command reads it from stdin, behind a boolean flag marked `.meta({ 'x-delivery': true })`, as `--password-stdin` does; an approval leaves that flag out. `createCli` refuses a schema that marks anything `x-secret`. `.meta({ 'x-carry': true })` on a global flag makes every next step repeat it.

## Output and exit codes

- Text, unless `--json` (or `--format json`). stdout holds only the answer: the text of a read, or `result.id` alone after a change when stdout is not a terminal or the run cannot prompt. The receipt of a change, its plan, prompts, warnings, errors and the `Next:` block go to stderr. With `--json`, stdout holds one envelope, indented only on a terminal: `{ "ok": true, "data", "meta": { "command", "next", "warnings" } }` or `{ "ok": false, "error": { "code", "message", "cause", "hint", "retryable", "userActionRequired", "details" }, "meta": { "command", "next" } }`. `--fields a,b.c` keeps only those paths of `data`; a path that matches nothing fails a read (exit 2) and warns after a change, also when its parent is kept whole beside it.
- Exit codes (`ExitCode`): 0 done, 1 failed, 2 usage, 3 approval required, 4 sign in first, 130 canceled or interrupted. A `CliError` keeps its own exit code, also across two copies of the package (`isCliError`); on exit 3 and 4, `userActionRequired` is true unless the error says otherwise.
- Prompts are styled unless `--no-color`, `NO_COLOR`, or `TERM=dumb`; `FORCE_COLOR` turns styles on.
- `--help` and `-h`, `<command> --schema` (`{ name, summary, effect, positionals, input, output }`), `--llms` and `--llms --json` come from the registry.
- A next step is `{ command, argv, placeholders?, why, when? }`: `ctx.next(words, why)`, `ctx.nextFor(command, input, why)` and `ctx.followUp(flags, { why, drop, command })` build them.

## Help topics and the reference

- `topics` in `createCli` are the pages of help that belong to no one command: `{ name, summary, body, section? }`, with a Markdown `body` of paragraphs, lists and code, and no headings. The root help and `--llms` list them, and the manifest carries them whole. A topic name that is also a command or a group name is a definition error.
- Every CLI gets the read command `help`: `help` prints the root help, `help <command words>` the help of a command or a group (the same page `--help` prints), and `help <topic>` a topic. Any other words are `unknown-topic`, exit 2, with the nearest command, group or topic. A CLI cannot define a command named `help`.
- `renderReference(manifest)` turns a manifest into one Markdown reference in the shape of a manual page: the name and synopsis, the description and the notes, the global flags, every command with its usage, flags, examples and notes, every topic as a section of its own, then `EXIT STATUS`, `ENVIRONMENT` and `FILES`, each from the topic whose `section` names it, and `SEE ALSO`. A Markdown-to-roff converter makes a man page of it.

## Tool commands

`toolCommand(tool, options)` types one entry by its tool, and `toCliCommands(entries, { gate, failureNext, onUnrenderedCall })` builds every command of a CLI.

- The tool's zod params are the command input. A friendlier input needs `mapInput`, and what it returns is parsed by the tool's params.
- The command's effect is the tool's one static `effect`. A read tool command runs the tool. A change tool command plans with the gate policy (`callChange`): a `blocked` decision stops with the gate's failure, and an `ask` decision is the plan. `apply` records the approval of that plan with the gate (`recordApproval`) and calls the tool with its params and a call id, so a tool wrapped with `requireApproval` makes the plan again and runs only while it is the approved one.
- A tool `failure` becomes a `CliError` with the same code, message, hint and `retryable`, and the tool's details plus the failure's `errorId` and `context` (`failureError`). `signed-out`, `step-up-required` and `app-signed-out` exit 4, `invalid-input` exits 2, any other code exits 1.
- A tool's text, summary, description and failure words go to the reader as the tool wrote them: they name no tool and no parameter, and the steps that follow travel as `calls` data.
- `id(details)` names what a change made (`CommandResult.id`), so a script reads it alone from stdout.
- The calls a tool suggests become the first next steps, through the first command bound to the tool that can make them (`toInput`, or the same names). `toolCallStep(entries)` writes any call the same way, for a host such as an MCP server.

## Exports

- The layer: `createCli`, `renderReference`, `CliError`, `isCliError`, `ExitCode`, `COMMAND_ERROR_CODES`, `AGENT_VARIABLES`, `flagName`, `decideApproval`, and the types `Cli`, `CliConfig`, `CliIO`, `CliManifest`, `CommandManifest`, `HelpTopic`, `ReferenceSection`, `CommandDefinition`, `ReadCommand`, `ChangeCommand`, `ImmediateCommand`, `ServeCommand`, `PassthroughCommand`, `Planned`, `PlanData`, `Approval`, `CommandContext`, `CommandResult`, `CommandExample`, `CommandErrorCode`, `CliErrorInit`, `Effect`, `InputSchema`, `JSONSchema`, `JSONSchemaType`, `NextStep`, `NextWord`, `StepOptions`, `FollowUpOptions`.
- The tool binding: `toolCommand`, `toCliCommands`, `toCliCommand`, `toolCallStep`, `failureError`, and the types `ToolCommandEntry`, `ToolCommandOptions`, `ToolCommandDeps`, `ToolBinding`, `ToolCallStep`, `FailureNext`.

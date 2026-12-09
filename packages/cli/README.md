# Constructive CLI

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/cli"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=packages%2Fcli%2Fpackage.json"/></a>
</p>

`constructive` (also `cnc`) uses the Constructive platform with no UI: sign in, create a database, and change its schema, from a terminal or from an agent. The same commands work for both, because every command reads a JSON Schema input, prints one JSON envelope with `--json`, keeps stdout for the answer alone, and never prompts an agent or a script.

```bash
npm install -g @constructive-io/cli
```

## The golden path

On a terminal, a person signs in, creates a database for the current directory and adds a table with its rules. Each change applies at once and prints a receipt; a change that can lose data, or change who may do what, shows its plan and asks first (y/N).

```bash
constructive login --api-endpoint https://api.example.com/graphql --email you@example.com
constructive db create my-app
constructive table add tasks --field title:text:required --field done:boolean:default=false \
  --node DataDirectOwner --rule '{"$type":"AuthzDirectOwner","privileges":["select","insert","update","delete"],"data":{"entity_field":"owner_id"}}'
constructive access explain tasks
constructive schema show
```

A script or an agent runs the same path with `--json`. The password comes from stdin. An agent never sees a prompt, even in a terminal (it sets `CLAUDECODE` or `AI_AGENT`, for example), so every change stops with exit 3, the plan in `error.details.plan` and its id in `error.details.planId`, so the agent can show the plan to the person first. Once they approve, the agent runs the next step, `--approve <id>`, which applies that plan and no other. A script that shows no plan to anyone gives `--yes` (or `-y`).

```bash
printf %s "$PASSWORD" | constructive login --api-endpoint https://api.example.com/graphql --email you@example.com --password-stdin --json
constructive db create my-app --json                       # exit 3, the plan, and meta.next: "constructive db create my-app --json --approve <id>"
constructive db create my-app --json --approve 4f1c2a9e0b7d  # applies that plan; provisioning can take a few minutes
id=$(constructive db create my-app --yes)                  # a script: any plan; stdout holds only the database ID
constructive status --json               # what is signed in, where, the server's version, and which database this directory uses
```

`--dry-run` shows the plan of a change and changes nothing. `constructive status` never fails for a missing piece; its `next` names the command for it. It also shows the version and commit the backend's server runs (`GET /version`), or "version unknown" with the reason, for example a server older than that route. Each next step has `argv`, the words to run as they are, and `placeholders` (such as `<name>`) to fill in first.

## Commands

Each command has one effect: `read` changes nothing, `write` changes something, and `destructive` can lose data or change who may do what. Every change to a database (every `db`, `table`, `field`, `relation`, `blueprint`, `access`, `entity-type`, `template` and `records` change, `db use` and `api mutate`) has a plan, and so do `agent add`, `agent renew`, `agent grant`, `agent delete`, `setup agent` and `account delete`: `--dry-run` shows the plan alone, and `--approve <id>` or `--yes` applies it. On the person's own terminal a `write` applies at once, and a `destructive` change, or any change made `--as` an agent, shows its plan and asks; any other run stops with exit 3 and the plan. `signup`, `login`, `logout`, the `mfa` and `password` commands, `app signup`, `app login`, `app logout`, `agent revoke` and the `context` commands change at once: they change only the person's own sign-in or stored contexts, or narrow what an agent may do, so they have no plan and refuse `--dry-run`. `codegen` takes its own flags, and `mcp` starts at once too; the host asks the person before each change made through it. The command layer runs the approval of every other change, so none can skip it. `context remove` signs out of the context's stored session first, as `logout` does.

| Group | Read | Write | Destructive |
| --- | --- | --- | --- |
| Account | `whoami`, `status` | `signup`, `login`, `logout`, `mfa add <method>`, `mfa remove <method>`, `mfa backup-codes`, `password change`, `password reset --email <email>` | `account delete` |
| Agents | `agent list` | `agent add <name>`, `agent renew <name>`, `agent revoke <name> --schema-changes` | `agent grant <name> --schema-changes`, `agent delete <name>` |
| Backends | `context list` | `context add <api-endpoint>`, `context use <name>`, `context remove <name>`, `context export`, `context export-file <path>` | |
| Database | `db list`, `db status`, `endpoints` | `db create <name>`, `db use <name-or-id>`, `db codegen` | `db recreate <name>`, `db delete [name-or-id]` |
| App and rows | `app members`, `records list <table>` | `app login`, `app signup`, `app logout`, `app members add <email>`, `records add <table>` | `app members approve <user-id>`, `app members defaults`, `records update <table>`, `records delete <table>` |
| Schema | `schema show [table]`, `table nodes [type]` | `table add <name> --rule <rule>`, `field add <table> <name>`, `field update <table> <name>`, `relation add <source> <target>`, `blueprint apply` | `table delete <name>`, `field retype <table> <name> --type <type>`, `field delete <table> <name>` |
| Access | `access types [type]`, `access explain [table]` | `access add <table> --rule <rule>` | `access set <table> --rule <rule>` |
| Entity types | `entity-type list` | `entity-type create <name>` | `entity-type delete <id>` |
| Templates | `template list` | `template create <name>`, `template apply <name>`, `template update <name>` | `template delete <name>` |
| GraphQL | `api query <document>`, `api search <term>`, `api describe <name>` | | `api mutate <document>` |
| Agent host | | `mcp` | `setup agent [name]` |
| Self-host | `server`, `explorer` | `codegen` | |

`constructive --help` lists them, after the three lines it starts with: `status` first, `--llms` for an agent, and that an agent shows the plan of a change to the person and applies it with `--approve <id>`, while `--yes` applies any plan unseen. `constructive <command> --help` (or `constructive help <command>`) shows the flags of one, `constructive <command> --schema` prints its input as JSON Schema, and `constructive --llms` (or `--llms --json` for the full manifest) is the index for agents.

## Help topics and the man page

The facts that belong to no one command are help topics, which the CLI prints and its manifest carries:

| Topic | What it covers |
| --- | --- |
| `constructive help output` | the text and the JSON envelope, `--fields`, `meta.next`, and prompts |
| `constructive help approval` | plans and their ids, `--dry-run`, `--approve`, `--yes`, exit 3, and the commands that change at once |
| `constructive help exit-codes` | the exit codes, and what the code of each failure means |
| `constructive help agents` | an agent's own key, `--as`, `setup agent` and the MCP server |
| `constructive help rules` | the one shape of an access rule, and `access types` |
| `constructive help blueprint-shape` | a valid blueprint, then every key of a table, a field, a node, a rule, a relation, an index and a constraint |
| `constructive help environment` | the `CONSTRUCTIVE_*` variables, `CI` and `DEBUG` |
| `constructive help files` | the store, the project binding in `.constructive/project.json`, and the MCP files of each host |

A topic name typed as a command (`constructive rules`) is `unknown-command`, and its next step is `help <topic>`.

`man constructive` (or `man cnc`) is the whole reference in one page: every command with its flags, examples and notes, then every topic. The page is made from the same registry and topics at build time, and `npm install -g @constructive-io/cli` installs it.

The database commands act on the database bound to the working directory: `db create` and `db use` write the binding (the database, its owner and the backend) to the directory's `.constructive/project.json`, which git leaves out, and nothing else; no app is cloned or installed. The binding names no endpoint and holds no secret: every request goes to the backend of the session. A binding with a value that is not of its form is neither sent to the backend nor shown: `status` and `db status` report the database as `invalid`. `db codegen` generates the typed SDK of the app in `packages/app` when you ask for it. Use `blueprint apply` for several related tables: `help blueprint-shape` gives a valid example and then every key of a blueprint, and `blueprint apply --schema` gives the keys as a JSON Schema. A field's `min` and `max` (of a number, or of the length of text) and `regexp` are checks the backend makes, which a plan and `schema show` show. Two checks on one column, or `CheckOneOf` on a column that is not text, are refused before any change, because the build cannot make them; for a range of numbers, the hint gives the field's `min` and `max`. `db delete [name-or-id]` deletes a database of the account (the bound one by default) with everything in it, and the directory's binding when it named it; it checks your password, then asks for the code the backend emails you, on a terminal or in a second run with `--code-stdin`, so the account needs email codes on.

Rows belong to the app's own users, under the app's own row rules, so the `records` commands act as a user of the app, never as your Constructive account. `app login` signs in to the app of the bound database (its `auth-<name>` plane) with an account of the app, from a prompt or `--password-stdin`, and keeps the sign-in in your store for that database; `app logout` ends it. The app keeps its own accounts: the first is the email and password of the account that created the database, and `app signup --email <email>` adds another, a second user to test the row rules with (it stores nothing; sign in as that user with `app login`). As the owner (your app sign-in), `app members add <email> --save-password <file>` makes a test user that signs in at once, with no email to open: the app makes the user and an invite, and the command takes the invite with a new password, which goes only to that file (mode 600), or with one from `--password-stdin`. `app members` lists the members by user id with their state (verified, approved, active; the app's member rules count only active members) and what a new member starts with, `app members approve <user-id>` approves one, and `app members defaults --approved` or `--verified` sets what a new member starts with. `records add <table> --records <json>` and `records update <table> --records <json>` add and change rows, and `records delete <table>` deletes the rows `--rows`, `--where`, `--sample` or `--all` name; each shows its plan first, with the exact rows, and its next step reads the rows back. `records list <table>` reads rows as that user, so a row the rules hide is not listed: every column, the key columns first, in the order of the primary key when the table has one, at most `--limit` rows (50 by default, 500 at most), all of them or those `--rows` or `--where` name (one of them, not both; a table with no single-column key takes `--where` only). Its data is the list of rows, so `--fields id,title` keeps those columns of each row. In a pipe its text is a header row of the column names over one tab-separated line per row (aligned on a terminal), with a boolean as `true` or `false`; a read that finds no row writes nothing to stdout. When the limit leaves rows out, a warning gives how many rows match; one read gives at most 500, so above that it says to narrow the read with `--where`. `api query --plane app` and `api mutate --plane app` send to the app's own API as that user, for related rows, totals or another order. With no app sign-in they send with no credential, which a table anyone may read accepts; when the app refuses such a request, the answer is `app-signed-out` (exit 4) with the `app login` step, as `records list` gives.

## Access

The access of a table is its row security rules and its grants. A rule has one shape everywhere (`table add`, `access set`, `access add`, `blueprint apply` and the MCP tools), which `constructive help rules` describes, with the rule types `access types` lists, each with its risks. The commands say what each rule checks in plain words from the node type registry; no command says yes or no about who can reach a row.

- **New tables.** `table add <name>` takes `--field name:type[:required][:default=<value>]`, `--node` (a Data node as its type, `DataDirectOwner`, or as JSON with its `data`) and `--rule` (a rule as JSON), each repeatable. With no `--rule` it stops with exit 2 (`missing-input`); its hint says that without a rule no one can read or change the rows, and its first step in `meta.next` adds the owner-only example `--rule '{"$type":"AuthzDirectOwner","privileges":["select","insert","update","delete"],"data":{"entity_field":"owner_id"}}'`, whose `owner_id` column the table gets from the rule. Every table also gets `id`, `created_at` and `updated_at`, and the columns its rules need; a `--field` that names one of those is refused.
- **Explain.** `access explain [table]` gives, for one table or every table, one plain sentence per stored rule with the risks of its rule types (in the text, each risk once per table), the grants, whether row security is on, and the findings. It finds a table by the name the lists give it, `users` included, whose table is in the schema of its module. A rule type's name in place of a table (`access explain AuthzDirectOwner`) fails with `not-found`, and its first step is `access types <type>`. In the JSON, and in `schema show`, each stored rule has the one rule shape, without the keys the backend sets (the member lists it resolves, the parse trees it stores, the table it records), so a rule you read can be written back; a rule whose stored data was only a parse tree comes back with empty `data`, and its sentence says what it checks. Its text ends with how to test the rules for real as two users of the app, trying the table as each in turn: `app members add` makes one, and `app login` signs in to the app as it. `access explain`, `access set` and `access add` end their next steps with both commands.
- **Set and add.** `access set <table> --rule <rule> ...` replaces every rule of the table in one change; the grants stay. Its plan shows the rules now and after, one sentence each, the findings it adds and removes, and the columns it adds. Its next steps are `access explain <table>`, and for a required column that no rule fills any more, `field update <table> <column> --no-is-required` and `field delete <table> <column>`. `access add <table> --rule <rule> ...` adds rules and keeps the ones the table has. Both change only the app's own tables: for a table in another schema, such as `users`, they fail with `unsupported`, and the step is `access explain <table>`. `table delete`, the `field` commands and `relation add` from such a table answer the same way, and for `users` their step is `access types AuthzDirectOwner`: a table of the app's own keeps data about each user in an owner column that points at the user. `access set` and `access add` also fail with `unsupported` for a table that a node of another table made, such as the history table of a `DataHistory` node, whose rules the backend copies from that table and keeps in step (the step is `access explain` of that table), and for the entity table of an entity type, whose rules the type made. `schema show` and `access explain` list both kinds, each marked with what made it. `relation add <table> users` links each row of a table of the app to a user, such as an assignee. A second rule of the same type, role and privilege is refused unless it has a `policy_name` of its own; or combine such rules in one `AuthzComposite`. The same rule for `anonymous` and for the signed-in is refused too, and because the signed-in are not members of `anonymous`, the hint keeps the rule for `anonymous` and gives the signed-in the same check inside an `AuthzComposite` rule. A rule is refused before any change when the read rules of the tables it reads lead back to its own table, because the database refuses those reads with "infinite recursion detected in policy"; the hint says how to break the loop.
- **Findings.** Each has a level (`high`, `medium`, `low`), a summary, the risk and the fix: an owner check without membership, app membership on rows of a team, a grant no rule lets anyone use, rules with row security off, a change that checks no one, a membership limit that blocks another rule, a write rule for people who cannot read the row, a raw part no rule type describes, columns that are not as a rule's Data node makes them, and rules that let in only active members of the app, which a new member is not until an admin approves them, unless the app's member defaults were changed. A finding fires when the structure may be wrong, and its words say so. When a command carries out the fix, it is a next step: for the app member rules, when each is an `AuthzAppMemberOwner` with only its owner column, `access set <table> --rule ... --dry-run` with `AuthzDirectOwner` on the same column and the other rules kept.

## Sign-in, contexts and the environment

A backend is a named context in the shared Constructive stash, which the `agent` CLI and the desktop app read too. `context add <api-endpoint>` stores one, and keeps the session stored under its name; a context whose agents were set up with its endpoints, or that holds a session other endpoints issued, is left as it is (`context-in-use`, exit 1), with the steps `agent delete <agent> --context <name>` for each agent first, while you are signed in, then `logout --context <name>`, which revokes its key, and the same `context add` again. `login` to other endpoints under that name gives the same steps. `context remove <name>` signs out of the context first; while agents of the person are filed under it, it removes nothing (`context-in-use`, exit 1), with the steps `agent delete <agent> --context <name>` for each, which ends its key, and the same `context remove` again. When the api host starts with `api.`, the other planes are derived from it (`api.example.com` gives `auth.example.com`, `modules.example.com`, …); any other host must give every plane with `--auth-endpoint`, `--modules-endpoint`, `--agent-endpoint` and `--compute-endpoint`. `login` signs in with email and password, makes an API key that lasts 30 days, stores it under the context, ends the password sign-in, and makes the context the active one. Sign in again before the key ends: `whoami` and `status` warn when it ends within a week. The password comes from a prompt, or from stdin with `--password-stdin`; it is never a flag value. An account with a second factor then needs its code: the backend emails it (or texts it), or an authenticator app shows it. A terminal asks for it; a run without one stops with `second-factor-required` (exit 4), and the step in `meta.next` gives the code on stdin with `--code-stdin`, within 10 minutes. `agent add`, `agent renew`, `setup agent` and `app login` take the code the same way. `--context <name>` runs one command against another stored context. A context name has lower-case letters, digits, `.`, `-` and `_`. A project's databases are entries in the shared `projects.json`, each with the endpoints it embeds; a network context holds only its own endpoints. `context export` copies the endpoints the project entry embeds for the bound database as the endpoints context a build reads. `--network` picks the network (default: `--context`, else the context of the bound backend). It opens no session and makes no request. `context export-file <path>` writes the same context to a file the build reads; it is a change with a plan, so a run without a terminal takes `--yes`. `context list` gives each context its `status`: `complete`, `incomplete` (with the `missing` planes and the `repair` step), `invalid` (with the `plane` that cannot be used, such as plain http to another machine, and the `repair` step), or `invalid-name` for a context another program stored under another name, with the directory to remove its file from, since no command acts on it.

A new account starts with `signup --api-endpoint <url> --email <email>`: the password comes as `login` takes it, the backend emails a confirmation link, and `login` works once the link is opened, or once `signup --email <email> --confirm` confirms the address with no browser: it reads that link and then the same password, from prompts, or with `--password-stdin` as two lines of stdin (`confirmation-refused`, exit 1, when the password or the link is not right). A value piped to stdin is one line: stdin with more lines than the command reads values (`--password-stdin` and `--code-stdin` one, `--confirm` and `password change` two) is `invalid-input`, exit 2, and nothing is sent. A `login` the backend refuses because the address is not confirmed yet (`sign-in-refused`, with `error.details.serverCode` `EMAIL_NOT_VERIFIED`) says so, and its next step, `signup --email <email> --resend`, sends the email again.

`whoami` and `status` show whether the email is confirmed, the second factors that are on, and whether the key is verified: the key `login` makes is not, so a change that needs a fresh check asks again. `password change` checks the current password and sets the new one (two prompts, or two lines of stdin with `--password-stdin`, the current one first); every other sign-in and key of the account ends. `password reset --email <email>` needs no sign-in: the backend emails a link, and `password reset --email <email> --confirm` reads that link and then the new password, as `signup --confirm` does (`reset-refused`, exit 1, for a used or old link); every sign-in and key of the account ends. `mfa add email` and `mfa add app` turn on a second factor after the password, `mfa remove` turns one off with a code, and `mfa backup-codes` makes codes for a sign-in without the app. Only the person runs these, in their own terminal, because they ask at a prompt and the app's key must not reach an agent: a run that cannot prompt stops with `person-required` (exit 4) and the step to hand to the person. `db delete` asks for a code by email, so an account without email codes gets that step too. `account delete` has a plan: its first run emails a token, and the run after gives it with `--code-stdin`; it does not delete the account's databases, which its plan names.

When a context's endpoints change, `status` names each plane that differs, and a new `login` replaces the session. The environment variables that take the place of the store, for CI and isolated runs, are in `constructive help environment`, and the files of the store are in `constructive help files`.

## The `api` commands

`api query` sends a GraphQL operation that only reads, at once. `api mutate` sends a mutation; without `--yes` it stops with the plan: the endpoint, the account, each root field with its arguments as written (fragments resolved), and the variables (their values only when given as text). With several operations in a document, `--operation-name` picks the one that runs, and the effect and the plan follow that one. `--query` and `--variables` take text, `@file`, or `-` for stdin; give a secret in a variable through `-` or `@file`. A file of a session store (the current one, or the default one under the home directory) is never read as input, through a symbolic link or a hard link either. `api search <term>` and `api describe <name>` read the schema of a plane by introspection, short by default (`--limit` shows more). `api search` lists a type or root field of exactly that name first, then the operations, then the types, then the fields of other types. No name of the API holds a word for an organization (`org`, `organization`, `team`), so `api search` of one says what an organization is here, a user of type 2 whose invites and members are on the admin plane, and its first steps are the searches that find those operations. No command manages an organization: `org`, `orgs`, `organization`, `team` or `invite` typed as a command answers the same, with the same steps. With no `--plane`, `api search` reads every plane it can reach at once and names the planes of each match, and `api describe` of a name the api plane does not have names the planes that have it. A rule or node type of the node type registry, or its parameters (`AuthzValueExistsParams`), is no GraphQL type, so `api describe` of one says so and steps to `access types <type>` or `table nodes <type>`. `api describe` shows a type's fields, an input type's fields with their defaults, or a field's arguments, and from a field it points to the input types its arguments take. When the backend refuses a document as GraphQL, the error keeps its message, "did you mean" included, and its next step reads the schema where the document went wrong: `api describe` of the field whose argument is unknown, of the type whose field is unknown, of the type the backend suggests for an unknown one, of a field's type that needs `{ ... }`, of the type of a required argument or input field left out, or of the type a value does not fit (a built-in scalar has none), with the run's `--plane`, or `api search` of a root field the plane does not have, on every plane. A list takes `where:`, not `filter:` or `condition:`, and the hint says so. A variable the operation does not declare, declares with another type than its argument takes, or never uses is a fault of the document (`--query`), and the hint says how to declare or remove it; a value of `--variables` that does not fit its variable, or a required one left out, is a fault of `--variables`, whichever way the backend sends it.

`--plane` picks where a request goes. A plane of the session's backend gets the session credential, or none when no one is signed in: `api` (the default), `auth`, `modules`, `agent` or `compute`, or a plane the CLI derives from an api host that starts with `api.`: `admin` (organizations, members, invites), `usage` (plans, billing, limits), `storage` (buckets, files), `objects`, `config` (secrets) or `remote` (machines). A plane of the app of the bound database gets the app sign-in (`app login`), or none: `app` (its data API), `app-auth` (where its users sign up and sign in), `app-admin` (its members and invites), `app-usage` or `app-storage`. Under `--as` only `app` is allowed, because an agent has no app sign-in of its own and the person's acts as the owner of the app on the other four. The operator planes `cluster` and `migrate` are not available.

## Agents

An agent is an identity of its own for a program that works for the signed-in person: a principal of the person on the backend, with its own key, which lasts 30 days. `constructive help agents` says what the key means, how `agent add`, `agent renew`, `agent grant`, `agent revoke` and `agent delete` change it, how `--as` acts as the agent, and which hosts get the tools that write.

### `setup agent`

`constructive setup agent [name]` sets a project up for the agent hosts it finds (Claude Code: `.claude`, `.mcp.json` or `CLAUDE.md`; Codex: `.codex` or `AGENTS.md`; Cursor: `.cursor`; or `--host`), in one plan:

1. **The agent.** It adds the agent (named after the folder by default, or the one the project's binding names, read-only for the schema unless `--allow-schema-changes`), or keeps the one that exists. An agent whose key ended gets a new key, as `agent renew` gives it. On an agent that exists, `--allow-schema-changes` grants it schema changes, as `agent grant` does; without the flag, an agent that has them keeps them. A new key needs the person's password, from a prompt or `--password-stdin`. When the binding holds an agent entry that is not a valid agent name and no name is given, it stops with `invalid-binding` (exit 2) without showing the entry, and the step is `setup agent <name>`, which replaces it.
2. **The binding.** It writes the agent's name to the project's `.constructive/project.json`, beside the database. `status`, `whoami` and a rerun read it there. Commands still act as the person unless they say `--as <name>`.
3. **The host entry.** Each host gets the MCP server `{ "command": "constructive", "args": ["mcp", "--as", "<name>", "--read-only"] }` in `.mcp.json`, `.codex/config.toml` or `.cursor/mcp.json`. Claude Code's entry drops `--read-only` once the agent may change the schema, because Claude Code shows the person the plan form of each change; for Claude Code it also creates `.claude/settings.local.json` allowing `mcp__constructive` where there is none, so the plan form is the one question (a file that exists is not edited, and the result gives the rule to add). The entries of Codex and Cursor keep `--read-only`, because the CLI cannot tell that they show the form; to let an agent write through such a host, take `--read-only` out of its entry's args by hand, once you have checked that the host shows you the plan of each change. It creates such a file only when it does not exist, and never edits one that does: for Claude Code it runs `claude mcp add --scope project constructive -- constructive mcp --as <name> --read-only` when `claude` is on the PATH, then reads `.mcp.json` again, and when the entry is not there (or `claude` failed), or `claude` is not on the PATH, the result gives the entry to add by hand. A file that already holds the entry is kept. When the `constructive` server there differs from the entry only in `--read-only` (after `agent grant` or `agent revoke`), the file is not edited either, and the result says to take `--read-only` out of its args, or add it, by hand. The plan never quotes what another `constructive` server in a host's file runs.
4. **The skill.** It installs no skill. Its next step is `npx skills add constructive-io/constructive-skills --skill constructive-headless`, which adds the Constructive skill to the host.

No secret is written to the project. A link on the way that leaves the project stops the run with `unsafe-path`, before the agent is added. After the person answers the question, it reads the host files again, and stops with `conflict` when one changed since the plan. `--dry-run` shows what it would add and write.

## Use with an agent host (MCP)

`constructive mcp` serves the tools behind the database commands to an agent host over the Model Context Protocol, on stdin and stdout, until the host closes stdin. `setup agent` writes the entry an agent host starts it with:

```json
{ "command": "constructive", "args": ["mcp", "--as", "<name>", "--read-only"] }
```

- **What it offers.** The same tools the database and access commands use, under their tool names (`describe_schema`, `create_field`, `set_access`, …), with the same parameters, plans and failures. A result carries the tool's text and an envelope (`{ ok, data, error?, calls? }`), and `calls` are the tool calls to make next. A tool whose result carries a secret, such as a new API key, is never served; the person runs it as a command. The record tools act as the user signed in to the app (`app login`), as the `records` commands do.
- **Who it acts as.** With `--as <name>` it acts as that agent: it serves the tools that write only when the agent may change the schema and `--read-only` is not given. Without `--as` it acts as the person and serves only the tools that read, unless `--write` adds the tools that write on the person's own session.
- **Approval.** Each tool that changes something, deletes among them, shows the person its plan in a form (MCP form elicitation) and runs only when they accept it, once, through the plan of its command; its result says what changed. A host that can't show the form gets the plan back, and nothing changes. Claude Code shows the form; for any other host, use `--read-only`, which `setup agent` keeps in the entries of Codex and Cursor.
- **Session and directory.** It acts on the session of `--context` (or the active one) and on the database bound to the working directory (`--cwd`). A wrong `--context` or a conflicting environment stops it at start with the usual error. A sign-in problem does not: it says so on stderr, each tool call answers with that failure, and once the person runs `constructive login` the server uses the new session without a restart.
- **Output.** Standard output carries only the protocol, also when the server fails to start: a wrong flag or context is an error on stderr with exit 2, and stdout stays empty. Anything else goes to stderr too, and the server never prompts. `--help` still prints to stdout. `--dry-run` is refused, because it has no plan, and so is `--yes`, which approves nothing here.

## The agent skill

The CLI ships no skill of its own: `constructive --llms`, `<command> --help` and `<command> --schema` describe this version. `npx skills add constructive-io/constructive-skills --skill constructive-headless` adds the Constructive skill, which points an agent to them, to `--as` and to the project binding.

## Output, exit codes and failures

`constructive help output` describes the text and the JSON envelope, and `constructive help exit-codes` the exit codes and what each failure code means.

A failed database command has the code of the tool behind it. `meta.next` starts with the calls the tool itself suggests, each as the command that makes it: `db create <database_name>` when the directory has no database, `access types <type>` for a rule whose data does not fit its type, the read that shows what exists after `not-found`, `name-taken` or `no-rows-changed`, `access explain <table>` after an access change that was applied but could not be checked (`unverified`), and the two `field` commands after an `access set` that leaves a required column no rule fills. Then come the steps only the CLI knows, by code:

| Codes | Next |
| --- | --- |
| `signed-out` | `login` (with the context's endpoint) |
| `step-up-required` | `login` again: the change needs a fresh sign-in |
| `no-backend` | `login --api-endpoint <url> --email <email>` |
| `not-bound`, `missing-credentials` | `db use <name-or-id>`, `db list` |
| `db-missing` | `db recreate <database_name>`, `db list` |
| `account-mismatch` | `whoami`, `db recreate <database_name>` |
| `partial` | `schema show` |
| `permission-denied`, `read-only` | `whoami` |
| `backend-unreachable` | `status` |
| `limit-reached` | `db list`, `db delete <name-or-id>` |
| `invalid-input` | the same command with `--schema`; from `api query` and `api mutate`, for a document the backend refuses, `api describe` or `api search` of the name it refused |
| `plan-changed`, `not-approved` | the same command with `--dry-run`: what it acts on changed after the plan was approved, so the person sees the new plan and its `--approve <id>` step |
| `db-suspended`, `database-unavailable`, `schema-unresolved`, `binding-live`, `binding-changed`, `binding-not-saved`, `reprovision-not-allowed`, `provision-stuck` | `db status` |
| `binding-write-failed` | `db use <name-or-id>` |
| `app-missing` | `codegen --endpoint <app-endpoint> --orm --output <project>/codegen`: the project has no app, so `db codegen` cannot write its SDK, and this generates an ORM client from the database's API instead |
| `query-too-large` | `api describe <field>` from `api query`; none from other commands |
| `invalid-credentials` | from `login`, `password reset --email <email>`; from `app login`, `api describe forgotPassword --plane app-auth` (the app's own reset, which emails a link) and `app members`; neither says whether the address has an account |
| `app-signed-out` | `app login --email <email> --password-stdin`, with an account of the app (your own email and password, for a database you created), then `app signup --email <email> --password-stdin`, which adds one |
| `not-found`, `name-taken`, `no-rows-changed`, `pending-other`, `provision-pending`, `ticket-lost`, `plan-required`, `conflict`, `unsupported`, `unverified`, `rate-limited`, `backend-error`, `failed` | none of its own: the tool's calls, the message and the hint say what to do |

A step repeats `--context` and `--cwd` when the run had them, so it acts on the same backend and directory.

## Self-host: server, explorer and codegen

`server` starts a Constructive GraphQL server on a local Postgres (the standard `PG*` variables pick it), `explorer` starts GraphiQL, and `codegen` generates React Query hooks or an ORM client from a schema, an endpoint or a database. They keep their own flags; run `constructive server --help`, `constructive explorer --help` or `constructive codegen --help`. For migrations and packages, use [pgpm](https://pgpm.io).

## What changed in 9.0.0

9.0.0 replaces the 8.x `cnc` commands with the commands above. Both binaries, `constructive` and `cnc`, run the same CLI.

| 8.x | 9.0.0 |
| --- | --- |
| `cnc context create <name> --endpoint <url>` | `constructive context add <api-endpoint> --name <name>`, or `constructive login --api-endpoint <url>` |
| `cnc context current` | `constructive context list` or `constructive status` |
| `cnc context delete <name>` | `constructive context remove <name>` |
| `cnc auth set-token <token>` | `constructive login` (email and password; the key is made for you), or `CONSTRUCTIVE_USER_ID`, `CONSTRUCTIVE_ACCESS_TOKEN` and `CONSTRUCTIVE_API_ENDPOINT` for CI |
| `cnc auth status` | `constructive whoami` or `constructive status` |
| `cnc auth logout` | `constructive logout` |
| `cnc execute --query <q>` or `--file <path>` | `constructive api query <document>` or `constructive api mutate <document>`, with `@file` or `-` for stdin |
| `cnc server`, `cnc explorer`, `cnc codegen` | the same, with the same flags |

- **Stored settings are not moved.** 8.x kept contexts and tokens under `~/.cnc`; 9.0.0 does not read or migrate them. Add each backend again with `context add` or `login --api-endpoint`.
- **The person's key lasts 30 days.** `login` makes an API key that lasts 30 days and ends the password sign-in. Sign in again before the key ends; `whoami` and `status` warn a week before.
- **Agents have their own key.** `agent add` and `setup agent` make a 30-day key for the agent's principal, with a fresh sign-in of the person. The CLI uses the key to get a short-lived token, keeps that token, and uses it again until it ends; whoever holds the key can act as the agent until the key ends, the person renews it, or `agent delete` deletes the agent. `agent renew` gives it a new key. A person's `logout` leaves agents live; `agent delete` ends one.
- **The person approves each change made through MCP in a plan form.** `mcp` without `--as` serves only the tools that read unless `--write` is given; each change, a delete among them, shows the person its plan and runs only when they accept it.
- **Rules are given as rules.** `table add` needs at least one `--rule`, and `access set` and `access add` take `--rule`, in the one rule shape; access presets are gone.
- **Nothing is set up in the project but the binding.** `db create` and `db use` write the binding to `.constructive/project.json` and clone or install no app. `setup agent` creates a host's MCP file only where there is none, and installs no skill.

# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [2.6.2](https://github.com/constructive-io/constructive/compare/node-type-registry@2.6.1...node-type-registry@2.6.2) (2027-01-01)

**Note:** Version bump only for package node-type-registry

## [2.6.1](https://github.com/constructive-io/constructive/compare/node-type-registry@2.6.0...node-type-registry@2.6.1) (2026-12-29)

**Note:** Version bump only for package node-type-registry

# [2.6.0](https://github.com/constructive-io/constructive/compare/node-type-registry@2.5.2...node-type-registry@2.6.0) (2026-12-29)

**Note:** Version bump only for package node-type-registry

## [2.5.2](https://github.com/constructive-io/constructive/compare/node-type-registry@2.5.1...node-type-registry@2.5.2) (2026-12-29)

**Note:** Version bump only for package node-type-registry

## [2.5.1](https://github.com/constructive-io/constructive/compare/node-type-registry@2.5.0...node-type-registry@2.5.1) (2026-12-25)

**Note:** Version bump only for package node-type-registry

# [2.5.0](https://github.com/constructive-io/constructive/compare/node-type-registry@2.4.0...node-type-registry@2.5.0) (2026-12-25)

**Note:** Version bump only for package node-type-registry

# [2.4.0](https://github.com/constructive-io/constructive/compare/node-type-registry@2.3.0...node-type-registry@2.4.0) (2026-12-25)

### Features

- **express-context:** read a database's models through its model_settings reader ([#2260](https://github.com/constructive-io/constructive/issues/2260)) ([1afc5dc](https://github.com/constructive-io/constructive/commit/1afc5dced02d7d25feaa16ebbd429fe0f4f1375c))

# [2.3.0](https://github.com/constructive-io/constructive/compare/node-type-registry@2.2.0...node-type-registry@2.3.0) (2026-12-24)

### Features

- **node-type-registry:** add ProcessArtifact families ([#2248](https://github.com/constructive-io/constructive/issues/2248)) ([e077f2d](https://github.com/constructive-io/constructive/commit/e077f2d38f037dd0d282b484f494525c677d6a0d))

# [2.2.0](https://github.com/constructive-io/constructive/compare/node-type-registry@2.1.2...node-type-registry@2.2.0) (2026-12-23)

### Features

- **node-type-registry:** add ProcessArtifact ([#2243](https://github.com/constructive-io/constructive/issues/2243)) ([8991b92](https://github.com/constructive-io/constructive/commit/8991b92adf582e9197f18d6cf19dd4d411a18f80))

## [2.1.2](https://github.com/constructive-io/constructive/compare/node-type-registry@2.1.1...node-type-registry@2.1.2) (2026-12-22)

### Bug Fixes

- **db-tools:** the entity column a rule adds references its entity type's table ([#2214](https://github.com/constructive-io/constructive/issues/2214)) ([1dab0c5](https://github.com/constructive-io/constructive/commit/1dab0c52adaf56d8222920a4e2756762a4a03e42)), closes [#4630](https://github.com/constructive-io/constructive/issues/4630)

## [2.1.1](https://github.com/constructive-io/constructive/compare/node-type-registry@2.1.0...node-type-registry@2.1.1) (2026-12-14)

**Note:** Version bump only for package node-type-registry

# [2.1.0](https://github.com/constructive-io/constructive/compare/node-type-registry@2.0.2...node-type-registry@2.1.0) (2026-12-09)

### Features

- **cli:** close the agent-experience gaps that a stress test and four eval rounds found ([#2148](https://github.com/constructive-io/constructive/issues/2148)) ([0f558a3](https://github.com/constructive-io/constructive/commit/0f558a36e3fdab75c7e062b02c45d3f84c95b46c))

## [2.0.2](https://github.com/constructive-io/constructive/compare/node-type-registry@2.0.1...node-type-registry@2.0.2) (2026-12-04)

**Note:** Version bump only for package node-type-registry

## [2.0.1](https://github.com/constructive-io/constructive/compare/node-type-registry@2.0.0...node-type-registry@2.0.1) (2026-12-02)

**Note:** Version bump only for package node-type-registry

# [2.0.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.24.1...node-type-registry@2.0.0) (2026-12-02)

- feat(agentic)!: the agent kit: the shared session, the MCP server and the typed command layer (#2094) ([9665130](https://github.com/constructive-io/constructive/commit/9665130cccf87e504a3f3dc57c86f5af91e5609d)), closes [#2094](https://github.com/constructive-io/constructive/issues/2094)

### BREAKING CHANGES

- agent login stores a 30-day API key, in place of a
  5-year key that the CLI renewed by itself; when it ends, run agent login
  again. A session stored by an earlier version records no backend, so it
  is not used; run agent login again. Plain http to an endpoint on another
  machine is refused; use its https URL. CONSTRUCTIVE_STASH_DIR replaces
  AGENT_HOME. @agentic-kit/cli no longer exports HOST_ENV_VARS.

- feat(command): approve one plan by its id, and shorter help, errors and approval text

* Every plan has an id: a short hash of the command and the plan, which
  says what the change acts on, where and as whom. --dry-run returns it in
  data.planId, exit 3 in error.details.planId, and the next step of both is
  --approve <id>. --approve applies the change only while the new plan has
  that id; otherwise it stops with plan-changed, exit 3 and the new plan.
  --yes still applies any plan. A flag that only says how a secret arrives,
  such as one the plan needs without a terminal, leaves the id as it is.
* Applying a change records the plan's table target under a new call id
  (recordApprovedTable, which the confirm gate now uses too) and passes that
  id to the tool, so delete_table refuses a table that is not the one the
  person approved.
* The kit requires inquirerer 4.10.1 (agentic/command, agentic/cli) and
  appstash 0.9.0 (agentic/session).
* The root help gives each command a short summary and an effect column, and
  points agents to --llms in place of its notes. A topic prints without the
  fences and backticks of its Markdown. The generic table prints its keys as
  header words and true as yes. The approval asks "Apply?" under the plan,
  and its errors and steps say the outcome first.

- fix(agentic)!: an approval binds the call and its plan, and every gated tool checks it at apply

One approval binding in the harness, for every host:

- approvalId hashes the action, its input as the tool parses it (without
  the parts its schema marks x-delivery), the directory and the plan. The
  gate's decision carries that parsed input, so every host binds the same
  value, whatever form its raw arguments took (a host that sends a key it
  leaves out as null, for one). The CLI's --approve <id> also binds the
  global flags, so an input a plan does not show, another --context or
  another directory gives another id.
- recordApproval keeps what a person approved for one call with the gate
  that made its plan. requireApproval wraps a tool: a call with a call id
  runs only while the plan that gate makes again is the approved one, and
  stops with plan-changed or not-approved otherwise, and the tool gets
  that plan's target as ctx.approved. delete_records deletes only the
  rows that target names. A host that lets the person untick tables of a
  delete records them in the approval (tables). Every db tool that
  changes something is wrapped, in the list and as its named export, so
  the check that only delete_table made now covers every gated tool. The
  confirm gate (pi, dsh), the command layer and the MCP server record the
  approval and pass the call id.
- The MCP preview carries the approval id in a signed requestState; an
  answer to a plan that has changed since it was shown gets the new plan.
- A plan names an existing table, and its field, by id, so a plan made for
  one cannot apply to one that replaced it. Plans show what they hid: a
  relation's delete action and whether it is required, an entity type's
  options, a template's name override, description and categories, a
  blueprint's nodes, relation kinds and counted parts.

* recordApprovedTable, takeApprovedTable and
  rememberApprovedTable are replaced by recordApproval, takeApproval and
  requireApproval. A host that passes a call id to a db tool that changes
  something must record the approval under it, and a host that left tables
  of a delete out passes them as the approval's tables. A gate policy's ask
  decision and a precondition's ready answer carry the input as the tool
  parses it.

* fix(node-type-registry): a BM25 or member-owner node may leave out its optional keys

SearchBm25's k1 and b and DataMemberOwner's membership_type had a null
default under a number or integer type. The blueprint check fills
defaults before it validates, so it filled null and refused the node:
a blueprint with a BM25 index or a member-owner table could not leave
these keys out. The registry now leaves these keys unset when omitted.

- fix(db-tools): the org name lookup asks the auth plane the host names

resolveOrgName derived the auth endpoint from the api endpoint by swapping
its first host label, so for an api host such as graphql.example.com it
sent the account bearer to auth.example.com, a host no one named, and it
missed an auth plane that lives elsewhere. A host now gives authEndpoint
in its backend config (the session's tools host does), and without it the
lookup derives the auth plane only from an api. host.

- feat(agentic): the command layer takes no secret flag, and names its approval flags and run phases

* A secret is never a flag or an --input value, since argv shows in the
  process list and in the shell history. createCli refuses a schema that
  marks anything x-secret, and a command reads a secret from stdin behind
  a boolean flag marked x-delivery, as --password-stdin does. The masking
  of secrets in output, errors, next steps, help and the manifest goes
  with it, and the approval id leaves out only x-delivery parts.
* One table says which approval flags (--dry-run, --yes and --approve)
  each kind of command takes, so every kind names every flag.
* A run reads its input, then runs the command. SIGINT while it reads
  stops it before the command starts, and SIGINT in the command's first
  synchronous step is reported as exit 130.
* The null rule finds the union branch that applies for list items as it
  does for objects. A --fields path under a parent that is kept whole must
  still exist. The inputs a tool binding requires come from the input JSON
  Schema, so building the CLI runs no transform of a tool parameter.

- fix(db-tools): a query the backend refuses says why

A failed answer named only its public code, HTTP status or error id, so a
query GraphQL refused before it ran (a misspelled field, a wrong type)
read "an error without a public code". That refusal has a location in the
query and no field path, and its words describe the query, not data:
they are now shown with the location. The text of an error a field
raised stays hidden.

- feat(db-tools)!: a project's binding is .constructive/project.json, not .env

The binding lived in the project's .env, beside the person's secrets. An
agent that read it to learn the database read every secret there too,
frameworks loaded it into the app, and the data plane honoured its
API_ENDPOINT pin, so a cloned project could send the app sign-in's
token to a host it named.

The binding is now .constructive/project.json, written only by the
tools: the database (id, name, owner), the backend it is on, the agent
setup agent names, and a pending provision request. It names no endpoint
and holds no secret, so every request goes to the host's backend. A
binding made on another backend is refused before any request, a value
not of its form is never used or shown, a .constructive that links
outside the project is never written through, and git leaves the file
out (.constructive/.gitignore). A replaced binding is archived in the
file. pi-host writes the same file for the cloud lane. Injected
CONSTRUCTIVE_* values keep working for headless hosts.

- the project binding is read from and written to
  .constructive/project.json; .env is no longer read. Bind a directory
  again with provision_database (adopt) or `db use`. The failure codes
  no-env and env-write-failed are now not-bound and binding-write-failed.
  fromEnvFile, readEnv, mergeEnv, provisionEnvVars, archiveBindingKeys
  and ARCHIVED_BINDING_KEYS are replaced by readProjectFile,
  updateProjectFile and PROJECT_FILE.

- feat(mcp): the plan form is the one approval, and changes that delete are served

Every change asked twice in Claude Code: its own prompt, which showed
only the raw input, then the server's plan form. The tools no longer ask
the host for a prompt (anthropic/requiresUserInteraction is gone): the
plan form, which shows what the call acts on, as whom and what it
changes, bound to the plan's approval id, is the one approval. A client
that can't show a form gets the plan back as unsupported, and nothing
changes. With that approval in place, tools whose effect is destructive
are served beside the ones that write.

- feat(agentic): an app sign-in per database, which the record tools act as

Rows belong to an app's own users, under the app's own row rules, and
only a host with an app preview could give the record tools such a
user, so a host with no preview could not reach rows at all.

@agentic-kit/session signs in to the auth plane of a database
(auth-<name>, derived from the context's own) as one of the app's
users, and keeps that sign-in for the database under the context, in
the store's cache with mode 0600 (appSignIn, appSignOut,
loadAppSession). Its tools host gives that sign-in as the database's
app token. db-tools asks the host for the app token of the database a
record tool acts on (previewToken receives it), takes the host's own
app sign-in step for app-signed-out (appSignInHint), and exports the
served updateRecordsTool and deleteRecordsTool by name.

- feat(agentic): a sign-in finishes with the code of a second factor

An account with a second factor could not sign in through the session at
all: the password step answered second-factor-required and stopped. Now
the password step starts the backend's challenge (sendMfaChallengeCode by
email, else by text message; nothing for an authenticator app) and throws
SecondFactorRequired with the challenge. Passing { challenge, code } in
place of the password to signIn, createAgent, renewAgentKey or appSignIn
finishes the same operation with completeMfaChallenge. A challenge goes
only to the auth endpoint that issued it, for its own email. An account
whose only factor gives no code (a security key) is
second-factor-unsupported.

saveSignInChallenge, loadSignInChallenge and clearSignInChallenge keep a
challenge in the store (mode 0600) for a host that takes the code on a
later run. agent login asks for the code after the password.

- feat(agentic)!: text unless --json, stdout keeps the answer, and a change asks by its consequence and actor

A run now settles three things apart. The format is text, unless --json
or --format json asks for one JSON envelope; an agent gets text too unless
it asks. A prompt needs stdin and stderr on a terminal, and no --json,
--no-input, --tty false, CI or agent variable (AI_AGENT, CLAUDECODE,
CODEX_SANDBOX, GEMINI_CLI, CURSOR_AGENT). Consent follows the change: on
the person's terminal a write applies at once with a receipt, and a
destructive change, or one the CLI's actsForAgent says an agent makes,
shows its plan and asks (y/N). Every other run stops with
approval-required, exit 3.

stdout holds only the answer: the text of a read, or the result's id
alone after a change when stdout is not a terminal (toolCommand takes an
id option for it). The receipt, the plan, prompts, warnings, errors and
the Next block go to stderr, and JSON is indented only on a terminal. A
no, Ctrl-C or the end of the input at a prompt is cancelled, exit 130,
"Canceled. Nothing changed." An error with exit 3 or 4 has
userActionRequired, and the --approve step has when: only after a person
approves the plan. A prompt names its flag in kebab-case, and drops its
styles with --no-color, NO_COLOR or TERM=dumb.

A plan shows the change first, then one line for where and as whom. A
delete lists at most five rows and counts the rest. The run-log gate,
dsh and pi render it the same way.

The session reads a refusal's code in the backend's error registry
(@constructive-io/errors): a public 4xx code is a refusal in the
registry's words (401: wrong credentials), and an internal or unknown
code is a backend failure. So an email that is not verified refuses the
sign-in in plain words, and an agent name the backend holds already is
name-taken. An agent session carries the person's email, so a plan made
as the agent names whose agent it is, and a change of rows names the app
user by the email of the app sign-in. update_records, delete_records and
set_access are destructive. The db-tools messages name the project's
binding, not a DATABASE_ID variable, and count rows in words.

- a run with no terminal prints text unless --json; the
  text of a change goes to stderr; a declined plan exits 130, not 1; a
  write on the person's terminal no longer asks.

- fix(db-tools): a refusal says what the backend's error registry says

A failed call named a public code, as in "the backend answered with the
code FORBIDDEN". The registry (@constructive-io/errors) ships words for
each public code, written for the person who sees them, so the answer
now quotes them: the backend answered "You do not have permission to do
that". A code the registry does not know, an error id and an HTTP status
are named as before, and the server's own text is still left out.

- fix(agentic): preserve approved targets and harden agent lifecycle

- fix(session): revoke keys from late sign-in responses

- fix(registry): update the DataFileRef parameter schema

## [1.24.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.24.0...node-type-registry@1.24.1) (2026-12-01)

**Note:** Version bump only for package node-type-registry

# [1.24.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.23.0...node-type-registry@1.24.0) (2026-11-30)

### Features

- **db-tools:** one records layer with update_records, and a registry that matches the backend ([#2107](https://github.com/constructive-io/constructive/issues/2107)) ([11fd23d](https://github.com/constructive-io/constructive/commit/11fd23d0398db9f4a15af9826cd6e7bbf1dc218b))

# [1.23.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.12...node-type-registry@1.23.0) (2026-11-28)

- feat(agentic)!: the tools layer: plain words and closed schemas in the registry, one rule shape and one effect per tool ([ef140ab](https://github.com/constructive-io/constructive/commit/ef140ab545a0693079de7804e6601a745d004f61))

### BREAKING CHANGES

- Authorization nodes reject unrecognized parameters. Membership nodes require
  a team kind or member list; use `entity_type` to name the team kind. Combine
  rules with `AND`, `OR`, or `NOT`. `AuthzValueExists` and `AuthzValueMatch`
  require `join`.

the blueprint exports leave @agentic-kit/harness.
Blueprint, BlueprintZod, FieldBlueprint, TableBlueprint,
expandBlueprintDefaults, fieldTypeToTypeName, toFieldType, toFieldDefault
and isInternalPolicy come from @agentic-kit/db-tools; BlueprintDefinition,
FieldType and FieldDefault come from node-type-registry; the policy
provisioning helpers (POLICY_PROVISIONING_CONFIG, buildNodeData and the
rest) and MUTATING_DB_TOOLS are removed.
GateHost.confirmTool(toolCallId, title, message, preview, target) takes
the preview and the target as required arguments. ConstructiveGateDeps is
{ effectOf, precondition }: precondition returns GateReadiness (blocked
with a failure, or ready with a target), in place of isProjectRunnable,
hasDataToken and gatedTools. GatePolicy.resolvePrompt returns a
GateDecision. GateResult may carry a failure. ConfirmPrompt has a
required target. A PlanRule has $type and policy_role. pi's
ConfirmGateDeps is Partial<ConstructiveGateResolvers>. run-log-gate's
gatePrompt is gatePrompt(title, message, target), and RunLogGateRequest
has a required target.
`describe_schema` and `explain_access` return rules in the authoring shape,
with `$type`and`policy_role` and without read-only fields.
Tools: manage_entity_types is replaced by list_entity_types,
create_entity_type and delete_entity_type; provision_database loses
reprovision (use replace_database); update_field loses new_type (use
retype_field); an add_policies rule is a BlueprintPolicy ($type,
privileges, permissive, policy_role, policy_name, data) in place of
policy_type, operations, role_name, is_permissive, data and node_data.

## [1.22.12](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.11...node-type-registry@1.22.12) (2026-11-26)

### Bug Fixes

- **deps:** bump pgsql-parser packages and libpg-query to 18.3.0 ([#2090](https://github.com/constructive-io/constructive/issues/2090)) ([3a342b8](https://github.com/constructive-io/constructive/commit/3a342b83da3e0a83a34eaef33b25154f5218d9fd))

## [1.22.11](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.10...node-type-registry@1.22.11) (2026-11-26)

### Bug Fixes

- **deps:** bump pgsql-parser packages ([#2087](https://github.com/constructive-io/constructive/issues/2087)) ([692df96](https://github.com/constructive-io/constructive/commit/692df96ef577462927bf1432d1b5a2aebe7485aa))

## [1.22.10](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.9...node-type-registry@1.22.10) (2026-11-26)

### Bug Fixes

- **deps:** update PostgreSQL parser packages ([#2083](https://github.com/constructive-io/constructive/issues/2083)) ([fda98b1](https://github.com/constructive-io/constructive/commit/fda98b15d79addede9aef463bd55e3061e8a3ef9))

## [1.22.9](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.8...node-type-registry@1.22.9) (2026-11-23)

### Bug Fixes

- **deps:** bump pgsql-parser to 18.4.4 ([36242d3](https://github.com/constructive-io/constructive/commit/36242d32e0cee4c367906a40bd546205db4b6e98))

## [1.22.8](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.7...node-type-registry@1.22.8) (2026-11-23)

**Note:** Version bump only for package node-type-registry

## [1.22.7](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.6...node-type-registry@1.22.7) (2026-11-21)

**Note:** Version bump only for package node-type-registry

## [1.22.6](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.5...node-type-registry@1.22.6) (2026-11-21)

**Note:** Version bump only for package node-type-registry

## [1.22.5](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.4...node-type-registry@1.22.5) (2026-11-14)

### Bug Fixes

- **deps:** pgsql-parser 18.3.4 family, libpg-query ^18.2.4 (Cloudflare Workers loadModule fix) ([236db15](https://github.com/constructive-io/constructive/commit/236db1534b722dcded1fedeb66d969d4078a9532))
- **deps:** pgsql-parser 18.3.5 / pgsql-deparser 18.4.5 family ([caadf88](https://github.com/constructive-io/constructive/commit/caadf8880241761c01b116bb80a8ead3fe957648))

## [1.22.4](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.3...node-type-registry@1.22.4) (2026-11-08)

**Note:** Version bump only for package node-type-registry

## [1.22.3](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.2...node-type-registry@1.22.3) (2026-11-05)

**Note:** Version bump only for package node-type-registry

## [1.22.2](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.1...node-type-registry@1.22.2) (2026-11-04)

### Bug Fixes

- **presigned-url:** read file liveness from status on every files table ([fb3b3d7](https://github.com/constructive-io/constructive/commit/fb3b3d74cc16705542e5eeecbeb832f6a36c3aee))

## [1.22.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.22.0...node-type-registry@1.22.1) (2026-11-01)

**Note:** Version bump only for package node-type-registry

# [1.22.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.21.0...node-type-registry@1.22.0) (2026-10-24)

### Bug Fixes

- **deps:** bump pgsql-parser packages (libpg-query 18.2.0) ([3a32f74](https://github.com/constructive-io/constructive/commit/3a32f74e77ad6eee8b4cff0450b09f752b4cd6ec))

# [1.21.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.20.2...node-type-registry@1.21.0) (2026-10-14)

**Note:** Version bump only for package node-type-registry

## [1.20.2](https://github.com/constructive-io/constructive/compare/node-type-registry@1.20.1...node-type-registry@1.20.2) (2026-10-13)

**Note:** Version bump only for package node-type-registry

## [1.20.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.20.0...node-type-registry@1.20.1) (2026-10-07)

**Note:** Version bump only for package node-type-registry

# [1.20.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.19.1...node-type-registry@1.20.0) (2026-10-02)

### Features

- **node-type-registry:** GuardStepUp accepts only fresh_auth, not password_or_mfa ([340ccce](https://github.com/constructive-io/constructive/commit/340cccea78dc51edca115c01f1f3f64d71acaf99))
- **step-up:** password_or_mfa is a distinct kind with its own error code ([2896778](https://github.com/constructive-io/constructive/commit/28967781b35c4413e3b124aa94929c98a7501f66))

## [1.19.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.19.0...node-type-registry@1.19.1) (2026-09-24)

**Note:** Version bump only for package node-type-registry

# [1.19.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.18.1...node-type-registry@1.19.0) (2026-09-17)

**Note:** Version bump only for package node-type-registry

## [1.18.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.18.0...node-type-registry@1.18.1) (2026-09-01)

**Note:** Version bump only for package node-type-registry

# [1.18.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.17.0...node-type-registry@1.18.0) (2026-08-19)

### Features

- **node-type-registry:** update the CheckOwnedRelation node type ([ac9f88b](https://github.com/constructive-io/constructive/commit/ac9f88b5a6ec93efed8bd50f54853b091dbc308a))

# [1.17.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.16.0...node-type-registry@1.17.0) (2026-08-18)

### Features

- **node-type-registry:** update the node type registry ([c240f33](https://github.com/constructive-io/constructive/commit/c240f333cc5ab72026cf393ca9b2d1104124fd0f))

# [1.16.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.15.0...node-type-registry@1.16.0) (2026-08-13)

### Features

- **node-type-registry:** mark all task-identifier fields as function-ref ([27fa5be](https://github.com/constructive-io/constructive/commit/27fa5be4939d859db447ae20e63156013ae4e2dd))
- **presets:** four presets that provision what they name ([c2d8857](https://github.com/constructive-io/constructive/commit/c2d8857eb9e2445c3987b770e0131a65539c5eee))

# [1.15.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.14.3...node-type-registry@1.15.0) (2026-08-10)

### Features

- **node-type-registry:** update the node type registry ([1404b35](https://github.com/constructive-io/constructive/commit/1404b3541d0d6acc9a271d0cb553bda21aaca5da))

## [1.14.3](https://github.com/constructive-io/constructive/compare/node-type-registry@1.14.2...node-type-registry@1.14.3) (2026-08-07)

**Note:** Version bump only for package node-type-registry

## [1.14.2](https://github.com/constructive-io/constructive/compare/node-type-registry@1.14.1...node-type-registry@1.14.2) (2026-08-06)

**Note:** Version bump only for package node-type-registry

## [1.14.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.14.0...node-type-registry@1.14.1) (2026-08-03)

**Note:** Version bump only for package node-type-registry

# [1.14.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.13.5...node-type-registry@1.14.0) (2026-08-02)

**Note:** Version bump only for package node-type-registry

## [1.13.5](https://github.com/constructive-io/constructive/compare/node-type-registry@1.13.4...node-type-registry@1.13.5) (2026-08-02)

**Note:** Version bump only for package node-type-registry

## [1.13.4](https://github.com/constructive-io/constructive/compare/node-type-registry@1.13.3...node-type-registry@1.13.4) (2026-08-01)

**Note:** Version bump only for package node-type-registry

## [1.13.3](https://github.com/constructive-io/constructive/compare/node-type-registry@1.13.2...node-type-registry@1.13.3) (2026-07-31)

**Note:** Version bump only for package node-type-registry

## [1.13.2](https://github.com/constructive-io/constructive/compare/node-type-registry@1.13.1...node-type-registry@1.13.2) (2026-07-31)

**Note:** Version bump only for package node-type-registry

## [1.13.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.13.0...node-type-registry@1.13.1) (2026-07-31)

**Note:** Version bump only for package node-type-registry

# [1.13.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.12.1...node-type-registry@1.13.0) (2026-07-31)

**Note:** Version bump only for package node-type-registry

## [1.12.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.12.0...node-type-registry@1.12.1) (2026-07-30)

**Note:** Version bump only for package node-type-registry

# [1.12.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.11.1...node-type-registry@1.12.0) (2026-07-30)

### Features

- **node-type-registry:** update the DataHistory node type ([49a6b2b](https://github.com/constructive-io/constructive/commit/49a6b2b16dcfd92b56c99b151f49581be37d00fb))

## [1.11.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.11.0...node-type-registry@1.11.1) (2026-07-30)

### Bug Fixes

- **errors:** propagate step-up error codes and fresh-auth requirements ([8c821b9](https://github.com/constructive-io/constructive/commit/8c821b9f020e428be3fcd4c7508d0903d1cae052))

# [1.11.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.10.0...node-type-registry@1.11.0) (2026-07-29)

**Note:** Version bump only for package node-type-registry

# [1.10.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.9.0...node-type-registry@1.10.0) (2026-07-29)

**Note:** Version bump only for package node-type-registry

# [1.9.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.7.1...node-type-registry@1.9.0) (2026-07-29)

### Bug Fixes

- **node-type-registry:** preserve registry documentation ([f8e049a](https://github.com/constructive-io/constructive/commit/f8e049ab4499599f68289de241c70af226e45884))

### Features

- **node-type-registry:** align node types and module presets ([a702967](https://github.com/constructive-io/constructive/commit/a7029678c6f2d7488509a222a9e8085a00b6563d))

## [1.7.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.7.0...node-type-registry@1.7.1) (2026-07-29)

### Bug Fixes

- **node-type-registry:** scope secret/identity/storage modules to match backend ([9408f8a](https://github.com/constructive-io/constructive/commit/9408f8ae56aca8e6fa68a1591a0f6a1b5e60b9b4))

# [1.7.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.6.0...node-type-registry@1.7.0) (2026-07-28)

**Note:** Version bump only for package node-type-registry

# [1.6.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.5.0...node-type-registry@1.6.0) (2026-07-28)

### Features

- **node-type-registry:** emit presets.json + node-types.json data artifacts ([8bb8471](https://github.com/constructive-io/constructive/commit/8bb8471dbe9c4a71409f8ec95d854d7f6078d8bb))

# [1.5.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.4.1...node-type-registry@1.5.0) (2026-07-28)

**Note:** Version bump only for package node-type-registry

## [1.4.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.4.0...node-type-registry@1.4.1) (2026-07-28)

**Note:** Version bump only for package node-type-registry

# [1.4.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.3.0...node-type-registry@1.4.0) (2026-07-27)

**Note:** Version bump only for package node-type-registry

# [1.3.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.2.0...node-type-registry@1.3.0) (2026-07-27)

**Note:** Version bump only for package node-type-registry

# [1.2.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.1.2...node-type-registry@1.2.0) (2026-07-27)

**Note:** Version bump only for package node-type-registry

## [1.1.2](https://github.com/constructive-io/constructive/compare/node-type-registry@1.1.1...node-type-registry@1.1.2) (2026-07-26)

**Note:** Version bump only for package node-type-registry

## [1.1.1](https://github.com/constructive-io/constructive/compare/node-type-registry@1.1.0...node-type-registry@1.1.1) (2026-07-26)

**Note:** Version bump only for package node-type-registry

# [1.1.0](https://github.com/constructive-io/constructive/compare/node-type-registry@1.0.0...node-type-registry@1.1.0) (2026-07-26)

**Note:** Version bump only for package node-type-registry

# [1.0.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.52.1...node-type-registry@1.0.0) (2026-07-21)

### Features

- upgrade parser stack to PG18 (pgsql-parser 18.1.1, libpg-query 18.1.2) ([5cccf91](https://github.com/constructive-io/constructive/commit/5cccf9136ec696ef356aa42c0b9a3e06caa101eb))

## [0.52.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.52.0...node-type-registry@0.52.1) (2026-07-20)

**Note:** Version bump only for package node-type-registry

# [0.52.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.51.1...node-type-registry@0.52.0) (2026-07-12)

**Note:** Version bump only for package node-type-registry

## [0.51.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.51.0...node-type-registry@0.51.1) (2026-07-11)

**Note:** Version bump only for package node-type-registry

# [0.51.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.50.0...node-type-registry@0.51.0) (2026-06-28)

**Note:** Version bump only for package node-type-registry

# [0.50.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.49.0...node-type-registry@0.50.0) (2026-06-12)

### Features

- **graphile-search:** replace sigmoid weighted-average with Reciprocal Rank Fusion (RRF) ([2c61257](https://github.com/constructive-io/constructive/commit/2c6125749d6b5f37a17ddbdefc3c0475bdfecdcf))

# [0.49.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.48.0...node-type-registry@0.49.0) (2026-06-09)

### Features

- add CheckScopedForeignKey node type to registry ([4aab4db](https://github.com/constructive-io/constructive/commit/4aab4db6c52f4080829a9a85b9e153b12f5cf9ff))
- add DataDenormalized node type to registry ([24a7572](https://github.com/constructive-io/constructive/commit/24a757260f2d847bd01dbf9784a12d8e5b662811))

# [0.48.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.47.0...node-type-registry@0.48.0) (2026-06-06)

### Features

- add GuardStepUp node type to node-type-registry ([d747e79](https://github.com/constructive-io/constructive/commit/d747e79e755bcdc75bc855039e1bd55d15218607)), closes [#1541](https://github.com/constructive-io/constructive/issues/1541)

# [0.47.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.46.0...node-type-registry@0.47.0) (2026-06-01)

### Bug Fixes

- **node-type-registry:** update BlueprintAgentConfig for has_resources/has_agents/has_plans ([e691aed](https://github.com/constructive-io/constructive/commit/e691aed0d26c630ae6715546addaa40f148e57ad))

### Features

- **node-type-registry:** add prefix override to all module config types ([5cd1852](https://github.com/constructive-io/constructive/commit/5cd1852ded5e739c74fd498eed45f6fe8074281e))

# [0.46.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.45.0...node-type-registry@0.46.0) (2026-05-31)

### Bug Fixes

- remove user_settings_module from b2b/b2b:storage (no extenders), clarify ordering in full ([923b0bd](https://github.com/constructive-io/constructive/commit/923b0bd775b7d20d6dc9e9f7acf980e7d4c8115c))

### Features

- add user_settings_module and i18n_module to presets ([88ecfbc](https://github.com/constructive-io/constructive/commit/88ecfbcfda38acd2d49e3214fda085d8e136cf0d))
- **node-type-registry:** update the module preset format ([e35a637](https://github.com/constructive-io/constructive/commit/e35a6370fbba09c0bf14e5ae9c4179accf3afc5f))

# [0.45.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.44.0...node-type-registry@0.45.0) (2026-05-30)

### Features

- add DataI18n node type definition for i18n translation tables ([185b2fc](https://github.com/constructive-io/constructive/commit/185b2fc7e6dac236891a2058878863b575b62047))
- rename config_secrets_user_module to user_credentials_module in presets ([71e026e](https://github.com/constructive-io/constructive/commit/71e026ed204d15371725afe27bec5aabf7b519fa)), closes issue #1418

# [0.44.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.43.1...node-type-registry@0.44.0) (2026-05-30)

**Note:** Version bump only for package node-type-registry

## [0.43.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.43.0...node-type-registry@0.43.1) (2026-05-29)

**Note:** Version bump only for package node-type-registry

# [0.43.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.42.0...node-type-registry@0.43.0) (2026-05-29)

### Features

- add FieldType/FieldDefault TS interfaces, remove SqlExpressionValidatorPreset from constructive-preset ([b79342c](https://github.com/constructive-io/constructive/commit/b79342cb1224fb74971abfa97c54cf2823d08d46))
- sync entity_lookup + dynamic scope resolution ([05224f5](https://github.com/constructive-io/constructive/commit/05224f569459fd51428b9fb08a0df06cd5680553)), closes [#1361](https://github.com/constructive-io/constructive/issues/1361) [#1368](https://github.com/constructive-io/constructive/issues/1368)

# [0.42.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.41.0...node-type-registry@0.42.0) (2026-05-26)

### Features

- **node-type-registry:** add AuthzMemberOwner + DataMemberOwner types ([e778ec9](https://github.com/constructive-io/constructive/commit/e778ec9523e5e6fdcc2b65fb2c9ef692963764a0)), closes [#1327](https://github.com/constructive-io/constructive/issues/1327)
- **node-type-registry:** finish blueprint knowledge and types ([7899c15](https://github.com/constructive-io/constructive/commit/7899c15ca28e9e0c0404b9077640c4832e625959))

# [0.41.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.40.0...node-type-registry@0.41.0) (2026-05-21)

### Features

- **node-type-registry:** sync latest registry definitions ([0a457ba](https://github.com/constructive-io/constructive/commit/0a457bad52bfaa185ae77158d81e171860eeb9a5))

# [0.40.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.39.0...node-type-registry@0.40.0) (2026-05-20)

### Features

- **node-type-registry:** add max_depth parameter to EventReferral ([e4305c5](https://github.com/constructive-io/constructive/commit/e4305c5ec6e27d1fd473cb0bb24fe1d3b257faf7))

# [0.39.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.38.0...node-type-registry@0.39.0) (2026-05-20)

### Features

- add scope field to BlueprintStorageConfig — 'app' or 'org' only ([b00e134](https://github.com/constructive-io/constructive/commit/b00e134a2176dc5f8e08b056bffc12c555f3efc8))
- make name optional on BlueprintEntityType for extend path ([ff59f11](https://github.com/constructive-io/constructive/commit/ff59f11f6b5184d3d48f01a919657adbf9ad16e4)), closes issue #1250

# [0.38.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.37.0...node-type-registry@0.38.0) (2026-05-19)

### Bug Fixes

- regenerate blueprint types from main base — storage changes only ([bfbcc36](https://github.com/constructive-io/constructive/commit/bfbcc36a78bfde4938fdbec792af882f6ed82bf5))

### Features

- add EventReferral node type definition ([433cace](https://github.com/constructive-io/constructive/commit/433cace84fc8d5ead1b4ef4f6ad33b8d0195fb9f)), closes [#877](https://github.com/constructive-io/constructive/issues/877)
- rename secrets_module to user_state_module and encrypted_secrets_module to user_secrets_module in presets and export pipeline ([2bb18f8](https://github.com/constructive-io/constructive/commit/2bb18f8c3c519bbe3df1e665dce32b9be64eab70))
- rename user_secrets_module/org_secrets_module to config_secrets_user_module/config_secrets_org_module ([4228cf8](https://github.com/constructive-io/constructive/commit/4228cf8f05e5fcefc8fd5a6a221a5cc098e71b76))
- update blueprint types for array-only multi-module storage ([f3ded0f](https://github.com/constructive-io/constructive/commit/f3ded0f41a7c2ba2d70ba08b34e86a3f08bfd38c))

# [0.37.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.36.0...node-type-registry@0.37.0) (2026-05-17)

### Bug Fixes

- rename EventTracker slug from data_event_tracker to event_tracker ([fcd551d](https://github.com/constructive-io/constructive/commit/fcd551db5d2cae13a3e0c521e0b82b3ff2bf987c))

### Features

- add BlueprintAchievement types to blueprint schema ([24ffee2](https://github.com/constructive-io/constructive/commit/24ffee2372675683e479348ad1df2943fc489f53))
- add embedding/extraction model config to node-type registry ([a89cede](https://github.com/constructive-io/constructive/commit/a89cede6708131aa9db02395c4b796561084f014))
- add has_invite_achievements property to BlueprintEntityType ([599c489](https://github.com/constructive-io/constructive/commit/599c489e25423476264af062e667437475c8b04a))
- add LimitWarning\* node type definitions (Counter, Aggregate, Rate) ([5a0a6f0](https://github.com/constructive-io/constructive/commit/5a0a6f072d0e951ecdbf842b968ec6ac1974ce6f))
- add MeterRateLimit node type to registry ([6678ba1](https://github.com/constructive-io/constructive/commit/6678ba1ed6a39fe8febb3f10148bfe52d12775aa))
- add search_indexes parameter to ProcessChunks and ProcessFileEmbedding ([#856](https://github.com/constructive-io/constructive/issues/856)) ([cb91702](https://github.com/constructive-io/constructive/commit/cb9170296e2d55c574bf9ec6c92e06a0b22a28a9))
- rename node types to LimitEnforce*/LimitTrack* naming convention ([41079d1](https://github.com/constructive-io/constructive/commit/41079d169a6e9fe211023cf704ae880fe79f3d0f))
- shared condition infrastructure + EventTracker node type ([b924346](https://github.com/constructive-io/constructive/commit/b9243463503dcd04ab0a155447971e812aa5ceb2))

# [0.36.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.35.0...node-type-registry@0.36.0) (2026-05-14)

### Bug Fixes

- align accepted parameter names with the Blueprint API ([dd7f177](https://github.com/constructive-io/constructive/commit/dd7f17750a76957f4d6001a47cd7f08afd6b112f))

### Features

- add missing parameter_schema defaults for centralized default normalization ([b36b55b](https://github.com/constructive-io/constructive/commit/b36b55b2ee2bb861820741c3a03e0cf70f124dde))

# [0.35.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.34.0...node-type-registry@0.35.0) (2026-05-14)

### Features

- add has_confirm_upload + confirm_upload_delay to BlueprintStorageConfig ([70acb56](https://github.com/constructive-io/constructive/commit/70acb56365116ffe9d694c831909e153c2c43970)), closes [#848](https://github.com/constructive-io/constructive/issues/848)
- **presets:** add devices_module to auth:hardened, b2b, and b2b:storage presets ([0aadbbb](https://github.com/constructive-io/constructive/commit/0aadbbb03c44ea7f7e8a01bfff6c782ac4625890))

# [0.34.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.33.1...node-type-registry@0.34.0) (2026-05-12)

### Features

- add relational/nested insert support and DataBulk node type ([63d5371](https://github.com/constructive-io/constructive/commit/63d5371131b17953d4891aeced62001e8115ce32))

## [0.33.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.33.0...node-type-registry@0.33.1) (2026-05-11)

**Note:** Version bump only for package node-type-registry

# [0.33.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.32.0...node-type-registry@0.33.0) (2026-05-11)

### Bug Fixes

- change Check\* node type category from 'data' to 'check' ([b8aa14e](https://github.com/constructive-io/constructive/commit/b8aa14e242346025621acd2de5b5caf744448f61))

### Features

- add CheckOneOf, CheckGreaterThan, CheckLessThan, CheckNotEqual node types ([3f645be](https://github.com/constructive-io/constructive/commit/3f645be69dbb1218f41f82c24f053c4bbc92bef7))

# [0.32.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.31.0...node-type-registry@0.32.0) (2026-05-11)

**Note:** Version bump only for package node-type-registry

# [0.31.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.30.0...node-type-registry@0.31.0) (2026-05-10)

### Features

- add DataBillingMeter and DataAggregateLimitCounter node types ([bd780ff](https://github.com/constructive-io/constructive/commit/bd780ff14493533df60781943ef1841e55abe8b9))

# [0.30.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.29.1...node-type-registry@0.30.0) (2026-05-10)

### Features

- add DataRealtime node type definition ([587f563](https://github.com/constructive-io/constructive/commit/587f563fc8b798e5b40ea4e0ccc09e56b99b5877))

## [0.29.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.29.0...node-type-registry@0.29.1) (2026-05-09)

### Bug Fixes

- add missing memberships_module:app dependencies to auth presets + add b2b:storage ([84ffd61](https://github.com/constructive-io/constructive/commit/84ffd61ea0df1e3e05e8228545feb4cef7f90883)), closes [#1067](https://github.com/constructive-io/constructive/issues/1067)

# [0.29.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.28.0...node-type-registry@0.29.0) (2026-05-08)

### Features

- add DataChunks node type, update DataFileEmbedding to compose it ([35a8aa3](https://github.com/constructive-io/constructive/commit/35a8aa3fb7f677161d8b3c542b6547a2af1f25e5))

# [0.28.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.27.0...node-type-registry@0.28.0) (2026-05-08)

**Note:** Version bump only for package node-type-registry

# [0.27.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.26.0...node-type-registry@0.27.0) (2026-05-08)

**Note:** Version bump only for package node-type-registry

# [0.26.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.25.0...node-type-registry@0.26.0) (2026-05-07)

### Features

- add AuthzFilePath to node_type_registry ([5e3fd59](https://github.com/constructive-io/constructive/commit/5e3fd599c8e79a244196e6a66f49dbd008f5804e))

# [0.25.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.24.0...node-type-registry@0.25.0) (2026-05-07)

### Features

- add DataFileEmbedding node type definition ([81b5321](https://github.com/constructive-io/constructive/commit/81b5321c89dbb20718334beff7abc65210fc320a))

# [0.24.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.23.0...node-type-registry@0.24.0) (2026-05-06)

### Features

- **node-type-registry:** strip membership_type from AuthzAppMembership ([92607d9](https://github.com/constructive-io/constructive/commit/92607d9b1ad906ebbd3ba5230492a085403b2a4b))

# [0.23.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.22.0...node-type-registry@0.23.0) (2026-05-06)

### Features

- **node-type-registry:** add DataLimitCounter, DataFeatureFlag, AuthzAppMembership ([0f42108](https://github.com/constructive-io/constructive/commit/0f42108b13b6579e0d49aee16b50c3dde9940693))
- **node-type-registry:** remove AuthzMembership, replaced by AuthzAppMembership ([3b3d8cd](https://github.com/constructive-io/constructive/commit/3b3d8cd1cf63c046b0c8021697f369d469683125))

# [0.22.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.21.0...node-type-registry@0.22.0) (2026-05-03)

### Bug Fixes

- make conditions type recursive for AND/OR/NOT combinators ([ed7b4af](https://github.com/constructive-io/constructive/commit/ed7b4aff8e0ebe49a13817cd26e17f9034d9aaf6))
- restore full JSON Schema for conditions alongside x-codegen-type ([de43bc0](https://github.com/constructive-io/constructive/commit/de43bc0eb0e2ed3937a9fec029ebe92ab20b803b))

### Features

- add conditions to DataJobTrigger + DataImageEmbedding node type ([b50fdf9](https://github.com/constructive-io/constructive/commit/b50fdf9cefee48460fec2e5a8853e077275549da))
- **node-type-registry:** complete column-ref annotations for all column-creating types ([e0ce86a](https://github.com/constructive-io/constructive/commit/e0ce86a1eca8e4408d75d2cd82214c262a53dd7e))
- remove confirmUpload, upload_requests, files.status — simplify storage ([e3c516d](https://github.com/constructive-io/constructive/commit/e3c516d35fe05a35b5117c2756bd1363872eafe1))

# [0.21.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.20.0...node-type-registry@0.21.0) (2026-05-02)

### Features

- **node-type-registry:** add missing defaults to centralize all defaults in registry ([d19fa8a](https://github.com/constructive-io/constructive/commit/d19fa8aa84c9bef87603e183ee0cd44ebc4b91fe))

# [0.20.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.19.0...node-type-registry@0.20.0) (2026-05-01)

### Features

- move node-type-registry to packages/ and add column-ref annotations ([32fb2f6](https://github.com/constructive-io/constructive/commit/32fb2f6fea9b5f0222b4caef81b09662bd59f60e)), closes [#767](https://github.com/constructive-io/constructive/issues/767)

# [0.19.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.18.1...node-type-registry@0.19.0) (2026-04-30)

### Features

- add has_invites and storage_table_provisions to blueprint types ([a958617](https://github.com/constructive-io/constructive/commit/a958617e990185b8fe5259888519c0a1fcdf9e11)), closes [#958](https://github.com/constructive-io/constructive/issues/958)
- rename storage_table_provisions -> provisions, remove storage_config.policies ([65719e8](https://github.com/constructive-io/constructive/commit/65719e814e28da464438e9dbfa7c1569e3542500))

## [0.18.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.18.0...node-type-registry@0.18.1) (2026-04-29)

**Note:** Version bump only for package node-type-registry

# [0.18.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.17.1...node-type-registry@0.18.0) (2026-04-29)

### Features

- add storage types to node type registry ([513cea3](https://github.com/constructive-io/constructive/commit/513cea33acc7921b444996fed8ea2713f6659a4a))
- tighten blueprint types — discriminated unions, typed privileges, FTS weights, grant tuples ([15172f5](https://github.com/constructive-io/constructive/commit/15172f57888c68e30dd6121b7a353afe9fe8541f))

## [0.17.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.17.0...node-type-registry@0.17.1) (2026-04-20)

**Note:** Version bump only for package node-type-registry

# [0.17.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.16.0...node-type-registry@0.17.0) (2026-04-20)

### Features

- **node-type-registry:** add module presets ([a81e845](https://github.com/constructive-io/constructive/commit/a81e845093ff676961dcd049fa1beeda94e85b72))

# [0.16.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.14.0...node-type-registry@0.16.0) (2026-04-18)

### Features

- **node-type-registry:** add source_field/target_field to RelationSpatial BlueprintRelation arm (v0.15.0) ([6e028c0](https://github.com/constructive-io/constructive/commit/6e028c069e6a64625e8b34b921e7c22f4edba133))

# [0.14.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.12.0...node-type-registry@0.14.0) (2026-04-18)

### Features

- **node-type-registry:** add RelationSpatial node type (v0.13.0) ([39d99c2](https://github.com/constructive-io/constructive/commit/39d99c2b35d9bc932238dd5a710f070f4d65fdbe)), closes [#844](https://github.com/constructive-io/constructive/issues/844)
- **node-type-registry:** add table_provision to BlueprintMembershipType ([10bf488](https://github.com/constructive-io/constructive/commit/10bf488d86e8bc13567cc24f67e5beb1249d39d4)), closes [#824](https://github.com/constructive-io/constructive/issues/824)

# [0.12.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.11.0...node-type-registry@0.12.0) (2026-04-17)

### Features

- register AuthzNotReadOnly policy type in node-type-registry ([4b7ef34](https://github.com/constructive-io/constructive/commit/4b7ef3429393a5877365cb99f29bc8173fe33f05)), closes [#814](https://github.com/constructive-io/constructive/issues/814)

# [0.11.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.10.1...node-type-registry@0.11.0) (2026-04-16)

### Features

- add BlueprintMembershipType interface for Phase 0 entity type provisioning ([c99433d](https://github.com/constructive-io/constructive/commit/c99433d5cdcc485c8f37c9186d74c08a1a42f350))
- add entity_type field to all 5 authz policy types ([e1f185d](https://github.com/constructive-io/constructive/commit/e1f185d23aa74db67346cdadd261c5e72891c4c8)), closes [#816](https://github.com/constructive-io/constructive/issues/816)

## [0.10.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.10.0...node-type-registry@0.10.1) (2026-04-04)

**Note:** Version bump only for package node-type-registry

# [0.10.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.9.1...node-type-registry@0.10.0) (2026-04-02)

### Features

- add DataCompositeField to node-type-registry ([e375541](https://github.com/constructive-io/constructive/commit/e3755415ebce0bf97c264ea466cebf77a62f400c))

## [0.9.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.9.0...node-type-registry@0.9.1) (2026-04-02)

### Bug Fixes

- add 'search' to categoryOrder in generate-types.ts + regenerate blueprint types ([02b66f2](https://github.com/constructive-io/constructive/commit/02b66f289f268fcae47ea49c28fdc88e789e2a31))

# [0.9.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.8.0...node-type-registry@0.9.0) (2026-04-01)

### Features

- update RelationManyToMany types - replace node_type/node_data with nodes[] array ([a2d9075](https://github.com/constructive-io/constructive/commit/a2d907584d677c9f6114f093e02e44b08163863e)), closes [#723](https://github.com/constructive-io/constructive/issues/723)

# [0.8.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.7.1...node-type-registry@0.8.0) (2026-03-31)

### Bug Fixes

- change BlueprintPolicy.policy_type to $type to match SQL convention ([ff94a16](https://github.com/constructive-io/constructive/commit/ff94a162fe7c94d3e823dbc45d7a5651478c997a))

### Features

- add table-level BlueprintTableIndex, BlueprintTableFullTextSearch, BlueprintTableUniqueConstraint types ([142443f](https://github.com/constructive-io/constructive/commit/142443febe5cbb888362435bb4f320f2ac4621dd))
- move node-type-registry to graphql/ and update for blueprint redesign ([7e17fae](https://github.com/constructive-io/constructive/commit/7e17faeb4b5f97868e5f50ebb9f09bdafa4e8081)), closes [#721](https://github.com/constructive-io/constructive/issues/721)

## [0.7.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.7.0...node-type-registry@0.7.1) (2026-03-31)

**Note:** Version bump only for package node-type-registry

# [0.7.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.6.2...node-type-registry@0.7.0) (2026-03-30)

### Features

- **node-type-registry:** add chunks property to DataEmbedding and DataSearch embedding params ([b1e3bce](https://github.com/constructive-io/constructive/commit/b1e3bce678714975e6c4487f99d7258c8a6ff7a3))

## [0.6.2](https://github.com/constructive-io/constructive/compare/node-type-registry@0.6.1...node-type-registry@0.6.2) (2026-03-30)

**Note:** Version bump only for package node-type-registry

## [0.6.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.6.0...node-type-registry@0.6.1) (2026-03-28)

### Bug Fixes

- **node-type-registry:** grant_privileges type is string[][] not string[] ([c749f96](https://github.com/constructive-io/constructive/commit/c749f961a11dbc2d8d39befdbe457f1b0ef2ace6))

# [0.6.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.5.1...node-type-registry@0.6.0) (2026-03-27)

### Bug Fixes

- avoid variable shadow in findTable (t -> tbl) ([f06802f](https://github.com/constructive-io/constructive/commit/f06802f11f8461d003f4c9690939e33f422f274b))

### Features

- **node-type-registry:** derive structural types from introspection JSON ([8231dc9](https://github.com/constructive-io/constructive/commit/8231dc905a1be1da1eb3c06ab4c7b349d9630523))

## [0.5.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.5.0...node-type-registry@0.5.1) (2026-03-27)

### Bug Fixes

- **node-type-registry:** BlueprintField uses is_required, not is_not_null ([8d000bf](https://github.com/constructive-io/constructive/commit/8d000bfba83495bfc481f061b34af16b1d1a5048))

# [0.5.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.4.0...node-type-registry@0.5.0) (2026-03-26)

### Bug Fixes

- delete preset.ts and remove unused graphile-settings/graphile-config deps from node-type-registry ([88d507d](https://github.com/constructive-io/constructive/commit/88d507d8084c992443d7afd46d478dd627f108e5))

### Features

- **node-type-registry:** add blueprint type codegen — generates TS types from node type definitions ([6490291](https://github.com/constructive-io/constructive/commit/649029106322baeedda4ce33ed195d0c3029d252))

# [0.4.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.3.1...node-type-registry@0.4.0) (2026-03-26)

### Bug Fixes

- **node-type-registry:** remove tx wrappers, add generated-file header with regen command ([e1dce46](https://github.com/constructive-io/constructive/commit/e1dce4662c26f13588eaf9a82edf17d6db8b8d5e))

### Features

- **node-type-registry:** extend generate-seed.ts to emit pgpm deploy/revert/verify files ([fee1211](https://github.com/constructive-io/constructive/commit/fee1211f32d5ae7225f1ab2e8397c4b42c0c4b04))

## [0.3.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.3.0...node-type-registry@0.3.1) (2026-03-26)

**Note:** Version bump only for package node-type-registry

# [0.3.0](https://github.com/constructive-io/constructive/compare/node-type-registry@0.2.2...node-type-registry@0.3.0) (2026-03-26)

### Features

- **node-type-registry:** add DataInheritFromParent, DataForceCurrentUser, DataImmutableFields ([066ff6d](https://github.com/constructive-io/constructive/commit/066ff6d09085c0dd562de8e3e8adf60d18442404))
- **node-type-registry:** sync with latest seed.sql — Field* removed, new Data* types added ([59a3439](https://github.com/constructive-io/constructive/commit/59a34396f3f547f28b9c2b53a7d61604b1777d0e))

## [0.2.2](https://github.com/constructive-io/constructive/compare/node-type-registry@0.2.1...node-type-registry@0.2.2) (2026-03-26)

**Note:** Version bump only for package node-type-registry

## [0.2.1](https://github.com/constructive-io/constructive/compare/node-type-registry@0.2.0...node-type-registry@0.2.1) (2026-03-26)

**Note:** Version bump only for package node-type-registry

# 0.2.0 (2026-03-25)

### Features

- add node-type-registry package — single source of truth for all 50 blueprint node types ([3fd4aa2](https://github.com/constructive-io/constructive/commit/3fd4aa28b3406eab3b7c810a4a7493ea45e269cb))

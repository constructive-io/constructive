import { type ChangeCommand, CliError, type CommandContext, ExitCode, failureError, isCliError, type NextStep, type Planned, type ReadCommand } from '@agentic-kit/command';
import type { PlanAccount, ToolFailure } from '@agentic-kit/harness';
import { randomBytes } from 'crypto';
import { accessSync, constants, existsSync, realpathSync, statSync } from 'fs';
import { rm, writeFile } from 'fs/promises';
import type { GraphQLError } from 'graphql';
import { homedir } from 'os';
import path from 'path';
import { z } from 'zod';

import type { CliCode } from '../errors';
import { within } from '../project-files';
import { activeAccount, APP_SIGN_IN_HINT, appSignInStep, AS_PERSON, changeExamples, CLI_NAME, failureNext, openSession, PASSWORD_STDIN, passwordNeeds, passwordWords, personOnly, readPassword, type Session, type StoredCredentialUse } from '../session';
import { type RequestNext, resolveTarget, send, type Target } from './api/target';
import { afterAppSignIn } from './app';

const MEMBERS = 'query AppMembers { appMemberships(orderBy: CREATED_AT_ASC) { nodes { id actorId isOwner isAdmin isVerified isApproved isActive isBanned isDisabled } } appMembershipDefaults(first: 1) { nodes { id isVerified isApproved } } }';
const MEMBER = 'query AppMember($userId: UUID!) { appMemberships(where: { actorId: { equalTo: $userId } }, first: 1) { nodes { id actorId isOwner isAdmin isVerified isApproved isActive isBanned isDisabled } } }';
const DEFAULTS = 'query AppMembershipDefaults { appMembershipDefaults(first: 1) { nodes { id isVerified isApproved } } }';
const PROVISION = 'mutation ProvisionAppUser($email: String!) { provisionAppUser(input: { email: $email }) { result { userId inviteId created } } }';
const INVITE_TOKEN = 'query AppInviteToken($id: UUID!) { appInvites(where: { id: { equalTo: $id } }, first: 1) { nodes { inviteToken } } }';
const CLAIM = 'mutation ClaimAppInvite($input: SignUpInput!) { signUp(input: $input) { clientMutationId } }';
const APPROVE = 'mutation ApproveAppMember($id: UUID!) { updateAppMembership(input: { id: $id, appMembershipPatch: { isApproved: true } }) { appMembership { id actorId isOwner isAdmin isVerified isApproved isActive isBanned isDisabled } } }';
const SET_DEFAULTS =
  'mutation SetAppMembershipDefaults($id: UUID!, $patch: AppMembershipDefaultPatch!) { updateAppMembershipDefault(input: { id: $id, appMembershipDefaultPatch: $patch }) { appMembershipDefault { id isVerified isApproved } } }';

type Membership = { id: string; actorId: string; isOwner: boolean; isAdmin: boolean; isVerified: boolean; isApproved: boolean; isActive: boolean; isBanned: boolean; isDisabled: boolean };
type Defaults = { id: string; isVerified: boolean; isApproved: boolean };
/** What a new member starts with. */
type StartState = Pick<Defaults, 'isVerified' | 'isApproved'>;

const startState = ({ isVerified, isApproved }: StartState): StartState => ({ isVerified, isApproved });

const startsWith = (state: StartState): string => `${state.isVerified ? 'verified' : 'not verified'} and ${state.isApproved ? 'approved' : 'not approved'}`;

/** A member of the app, as these commands give it: the user id, and the state of their membership. */
export type AppMember = Omit<Membership, 'id' | 'actorId'> & { userId: string };

const memberOf = ({ id: _id, actorId, ...state }: Membership): AppMember => ({ userId: actorId, ...state });

/** The app's admin plane, as its owner: the person's app sign-in, which only the owner or an admin of the app may use for this. */
type OwnerTarget = Target & { database: { id: string; name: string }; credential: { kind: 'app'; bearer: string; account: PlanAccount } };

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');

const ACTIVE_WORDS = "A member is active once verified (their email confirmed) and approved; the app's member rules count only active members.";

const ownerLogin = (session: Session, ctx: CommandContext, why: string): NextStep => appSignInStep(ctx, activeAccount(session)?.email, why);

/** The steps after a failed request: a refusal means the app user signed in is not the owner or an admin of the app. */
const ownerNext = (session: Session, ctx: CommandContext, command: string): RequestNext => (failure) =>
  failure.code === 'permission-denied'
    ? [ownerLogin(session, ctx, "Sign in to the app as its owner, with the person's own email and password: only the owner or an admin of the app manages its members")]
    : failureNext(failure, ctx, [], command);

/** The admin plane of the app of this directory, with the app sign-in, which must be there: the members are the owner's to see and change. */
async function ownerTarget(session: Session, ctx: CommandContext, command: string): Promise<OwnerTarget> {
  const target = await resolveTarget({ plane: 'app-admin' }, session, ctx);
  if (target.credential.kind === 'app' && target.database) return target as OwnerTarget;
  const failure: ToolFailure = {
    code: 'app-signed-out',
    message: `${CLI_NAME} ${command} acts as the owner of the app ${target.database?.name}, and no one is signed in to the app.`,
    hint: APP_SIGN_IN_HINT
  };
  throw failureError(failure, undefined, [ownerLogin(session, ctx, "Sign in to the app as its owner, with the person's own email and password")]);
}

const planTarget = (admin: OwnerTarget) => ({ kind: 'database' as const, database: admin.database, apiEndpoint: admin.endpoint, account: admin.credential.account });

async function readMember(admin: OwnerTarget, userId: string, next: RequestNext): Promise<Membership | undefined> {
  const data = (await send(admin, { query: MEMBER, variables: { userId } }, `Reading the member ${userId} of the app ${admin.database.name}`, next)) as { appMemberships: { nodes: Membership[] } };
  return data.appMemberships.nodes[0];
}

const membersStep = (ctx: CommandContext): NextStep => ctx.next(['app', 'members'], 'See the members of the app and their state', AS_PERSON);

/** A new file for the password of a test user outside every project, which a step names as a path no shell needs to expand. */
function testUserFile(): string {
  for (let count = 1; ; count += 1) {
    const file = path.join(homedir(), count === 1 ? 'test-user.pw' : `test-user-${count}.pw`);
    if (!existsSync(file)) return file;
  }
}

const addStep = (ctx: CommandContext): NextStep =>
  ctx.next(['app', 'members', 'add', { placeholder: 'email' }, '--save-password', testUserFile()], 'Make a test user of the app, who signs in at once', AS_PERSON);

/** The steps that test the rules of a table for real: make a user of the app as its owner, then sign in to the app as it. */
export const testUserSteps = (ctx: CommandContext): Promise<NextStep[]> =>
  afterAppSignIn(ctx, [
    addStep(ctx),
    ctx.next(['app', 'login', '--email', { placeholder: 'email' }, '--password-stdin'], 'Sign in to the app as that user, with its password file on stdin, and try the table as it', AS_PERSON)
  ]);

function membersText(database: string, signedIn: PlanAccount, members: AppMember[], defaults: Defaults | null): string {
  const rows = [
    ['user id', 'role', 'verified', 'approved', 'active', ''],
    ...members.map((member) => [
      member.userId,
      [member.isOwner ? 'owner' : member.isAdmin ? 'admin' : 'member', ...(member.isBanned ? ['banned'] : []), ...(member.isDisabled ? ['disabled'] : [])].join(', '),
      yesNo(member.isVerified),
      yesNo(member.isApproved),
      yesNo(member.isActive),
      member.userId === signedIn.userId ? `you: ${signedIn.email}` : ''
    ])
  ];
  const widths = rows[0].map((_cell, column) => Math.max(...rows.map((row) => row[column].length)));
  return [
    `Members of the app ${database} (${members.length}), read as ${signedIn.email}:`,
    ...rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd()),
    defaults ? `New members start ${startsWith(defaults)}. ${ACTIVE_WORDS}` : 'The app has no membership defaults.'
  ].join('\n');
}

type MembersData = { database: { id: string; name: string }; signedIn: PlanAccount; defaults: StartState | null; members: AppMember[] };

const appMembers: ReadCommand<z.ZodObject<Record<string, never>>, MembersData> = {
  name: 'app members',
  summary: 'List the members of the app of this directory',
  description:
    'Lists the members of the app of the database bound to this directory, as its owner (your app sign-in, from app login): the user id of each, whether they are the owner or an admin, ' +
    'and whether they are verified, approved and active; then what a new member starts with. ' +
    `${ACTIVE_WORDS} The app shows the email of no other member, so a member is named by user id. ` +
    `"${CLI_NAME} app members add" makes a test user, "${CLI_NAME} app members approve" approves a member, and "${CLI_NAME} app members defaults" sets what a new member starts with.`,
  effect: 'read',
  input: z.object({}),
  examples: [{ command: `${CLI_NAME} app members` }],
  async run(_input, ctx) {
    personOnly(ctx, 'app members', 'reads the members as the owner of the app, with your app sign-in, and an agent has no part in it');
    const session = await openSession(ctx);
    const admin = await ownerTarget(session, ctx, 'app members');
    const data = (await send(admin, { query: MEMBERS }, `Reading the members of the app ${admin.database.name}`, ownerNext(session, ctx, 'app members'))) as {
      appMemberships: { nodes: Membership[] };
      appMembershipDefaults: { nodes: Defaults[] };
    };
    const members = data.appMemberships.nodes.map(memberOf);
    const defaults = data.appMembershipDefaults.nodes[0] ?? null;
    const { account } = admin.credential;
    const self = members.find((member) => member.userId === account.userId);
    const result = {
      data: { database: admin.database, signedIn: account, defaults: defaults ? startState(defaults) : null, members },
      text: membersText(admin.database.name, account, members, defaults)
    };
    if (!self?.isOwner && !self?.isAdmin) {
      return {
        ...result,
        warnings: [`${account.email} is not the owner or an admin of the app ${admin.database.name}, so the list holds only the members that user may see. Sign in to the app as its owner to see every member.`],
        next: [ownerLogin(session, ctx, "Sign in to the app as its owner, with the person's own email and password, to see every member")]
      };
    }
    const waiting = members.filter((member) => !member.isApproved && !member.isBanned).slice(-3).reverse();
    return {
      ...result,
      next: [
        ...waiting.map((member) => ctx.next(['app', 'members', 'approve', member.userId], "Approve this member: the app's member rules count them once approved", AS_PERSON)),
        addStep(ctx)
      ]
    };
  }
};

const AddInput = z.object({
  email: z.email().describe('The email of the test user. The app sends an invite email to it, which the test user does not need'),
  save_password: z.string().optional().describe('Make a new password for the test user and write it to this file, readable only by you. The file must not exist yet, and must be outside the project, as nothing secret is written to it'),
  ...PASSWORD_STDIN
});

type Added = Planned & StoredCredentialUse & { session: Session; admin: OwnerTarget; auth: Target; file?: string };

type AddData = { database: { id: string; name: string }; user: { userId: string; email: string }; member: AppMember; passwordFile?: string };

/** What failed after the app made the user, with no password set: the same command finishes it, as the app keeps the invite for 6 months. */
const notFinished = (email: string, why: string): CliError =>
  new CliError<CliCode>({
    code: 'backend-error',
    message: `The app made the user ${email}, but ${why}, so the user has no password yet and cannot sign in.`,
    hint: 'Run the same command again: the app keeps the invite of the user for 6 months, and the command finishes it. If it fails again, check the backend logs.',
    exitCode: ExitCode.failure
  });

/** Why `file` cannot take a new password, or undefined: it must be new, in a directory this run writes to, outside the project. */
function passwordFileProblem(file: string, project: string): string | undefined {
  const directory = path.dirname(file);
  if (existsSync(file)) return 'which exists. The command writes a new file only, so it never replaces a password you keep';
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return 'in a directory that does not exist';
  try {
    accessSync(directory, constants.W_OK);
  } catch {
    return 'in a directory this run cannot write to';
  }
  if (within(realpathSync(project), path.join(realpathSync(directory), path.basename(file)))) return `inside the project ${project}, and nothing secret is written to the project`;
  return undefined;
}

/** Whether the app refused the claim of the invite, so it set no password: an answer that may have been lost says it may have applied the claim. */
const claimRefused = (error: unknown): boolean =>
  isCliError(error) && !((error.details as { errors?: Array<Pick<GraphQLError, 'extensions'>> } | undefined)?.errors ?? []).some((one) => one.extensions?.mayHaveApplied === true);

/** A failure after the app may have set the new password: the file keeps it, as its only copy. */
function passwordKept(error: unknown, file: string, userId: string, ctx: CommandContext): unknown {
  if (!isCliError(error)) return error;
  return new CliError<CliCode>({
    code: error.code as CliCode,
    message: `${error.message} The new password is kept in ${file}, as the app may have set it.`,
    hint: `See whether the user ${userId} is verified with "${CLI_NAME} app members": if so, the test user signs in with the password in ${file}; if not, delete ${file} and run this command again.`,
    exitCode: error.exitCode,
    retryable: error.retryable,
    details: error.details,
    next: [membersStep(ctx), ...(error.next ?? [])]
  });
}

const appMembersAdd: ChangeCommand<typeof AddInput, AddData, Added> = {
  name: 'app members add',
  summary: 'Make a test user of the app of this directory',
  description:
    'Makes a user of the app of the database bound to this directory, as its owner (your app sign-in, from app login), with a password, so that the user signs in at once with app login: a second user to test the row rules with. ' +
    'The app makes the user and an invite; the command takes the invite with the password, which verifies and approves the user, so no email has to be opened. ' +
    'The address counts as confirmed with no mail check, and the app sends an invite email to it, so use an address of your own, such as you+test@example.com. ' +
    'The password comes from a prompt on a terminal, from stdin with --password-stdin, or new with --save-password <file>, a new file outside the project; never from a flag, and never in the output. ' +
    'An address that has an account of the app already is refused, and its password stays as it is.',
  effect: 'write',
  input: AddInput,
  positionals: ['email'],
  examples: [
    ...changeExamples('app members add you+test@example.com --save-password "$HOME"/test-user.pw', { plan: 'See the plan of a test user whose new password goes to test-user.pw in your home directory' }),
    { command: `cat "$HOME"/test-user.pw | ${CLI_NAME} app login --email you+test@example.com --password-stdin`, description: 'Then sign in to the app as the test user' }
  ],
  async plan(input, ctx) {
    personOnly(ctx, 'app members add', 'acts as the owner of the app, with your app sign-in, and an agent has no part in it');
    if (input.save_password !== undefined && input.password_stdin) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: '--save-password and --password-stdin were both given, and the password comes from one of them.',
        hint: 'Pass --save-password <file> for a new password, or --password-stdin for one you pipe in.',
        exitCode: ExitCode.usage,
        details: { flag: '--save-password' }
      });
    }
    const file = input.save_password === undefined ? undefined : path.resolve(ctx.cwd, input.save_password);
    const unusable = file && passwordFileProblem(file, ctx.cwd);
    if (unusable) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `--save-password names ${file}, ${unusable}.`,
        hint: `Name a new file outside the project, in a directory that exists and that you can write to, such as ${testUserFile()}.`,
        exitCode: ExitCode.usage,
        details: { flag: '--save-password' }
      });
    }
    const session = await openSession(ctx);
    const admin = await ownerTarget(session, ctx, 'app members add');
    const auth = await resolveTarget({ plane: 'app-auth' }, session, ctx);
    return {
      plan: {
        title: `Make the test user ${input.email} of the app ${admin.database.name}`,
        message: [
          `+ user ${input.email}  a member of the app ${admin.database.name}, verified and approved`,
          `  password  ${file ? `new, written to ${file}` : input.password_stdin ? 'from stdin' : 'asked for'}`,
          '! The address counts as confirmed with no mail check, and the app sends an invite email to it.'
        ].join('\n'),
        target: planTarget(admin)
      },
      ...(file ? {} : passwordNeeds(input.password_stdin)),
      sendsStoredCredential: false,
      session,
      admin,
      auth,
      ...(file ? { file } : {})
    };
  },
  async apply(input, { session, admin, auth, file }, ctx) {
    const app = admin.database.name;
    const next = ownerNext(session, ctx, 'app members add');
    const password = file
      ? randomBytes(24).toString('base64url')
      : await readPassword(ctx, { stdin: input.password_stdin, command: 'app members add', prompt: 'Password for the test user', cause: `The test user ${input.email} of the app ${app} signs in with it.` });
    const provisioned = (await send(admin, { query: PROVISION, variables: { email: input.email } }, `Making the user ${input.email} of the app ${app}`, next)) as {
      provisionAppUser: { result: { userId: string; inviteId: string | null; created: boolean } };
    };
    const { userId, inviteId } = provisioned.provisionAppUser.result;
    if (!inviteId) {
      throw new CliError<CliCode>({
        code: 'conflict',
        message: `The app ${app} has an account of ${input.email} already, so no test user was made, and its password stays as it is.`,
        hint: 'Sign in as that user with its own password, or make the test user with another address, such as a new +tag.',
        exitCode: ExitCode.failure,
        details: { userId },
        next: [ctx.next(['app', 'login', '--email', input.email, ...passwordWords(ctx.interactive)], 'Sign in to the app as that user, with its own password', AS_PERSON), membersStep(ctx)]
      });
    }
    const invite = (await send(admin, { query: INVITE_TOKEN, variables: { id: inviteId } }, `Reading the invite of ${input.email}`, next)) as { appInvites: { nodes: Array<{ inviteToken: string }> } };
    const inviteToken = invite.appInvites.nodes[0]?.inviteToken;
    if (!inviteToken) throw notFinished(input.email, 'its invite could not be read');
    if (file) await writeFile(file, password, { mode: 0o600, flag: 'wx' });
    // The invitee takes the invite as a person who is not signed in, as the sign-up page of the app does.
    const anonymous: Target = { ...auth, credential: { kind: 'none', why: '' } };
    try {
      await send(anonymous, { query: CLAIM, variables: { input: { email: input.email, password, inviteToken } } }, `Setting the password of ${input.email} with its invite`, (failure) => failureNext(failure, ctx, [], 'app members add'));
    } catch (error) {
      if (!file) throw error;
      if (!claimRefused(error)) throw passwordKept(error, file, userId, ctx);
      await rm(file, { force: true });
      throw error;
    }
    let member: Membership | undefined;
    try {
      member = await readMember(admin, userId, next);
    } catch (error) {
      throw file ? passwordKept(error, file, userId, ctx) : error;
    }
    if (!member?.isVerified) {
      if (!file) throw notFinished(input.email, 'the app did not take its invite');
      const unverified = new CliError<CliCode>({ code: 'backend-error', message: `The app took the invite of ${input.email}, but does not show the user as verified.`, exitCode: ExitCode.failure });
      throw passwordKept(unverified, file, userId, ctx);
    }
    return {
      data: { database: admin.database, user: { userId, email: input.email }, member: memberOf(member), ...(file ? { passwordFile: file } : {}) },
      id: userId,
      text:
        `Made the test user ${input.email} (${userId}) of the app ${app}: ${member.isActive ? 'verified, approved and active' : `verified, ${member.isApproved ? 'approved' : 'not approved'}`}. ` +
        (file ? `Its password is in ${file}.` : 'It signs in with the password you gave.'),
      next: [
        ctx.next(['app', 'login', '--email', input.email, '--password-stdin'], file ? `Sign in to the app as the test user, with ${file} on stdin` : 'Sign in to the app as the test user, with its password on stdin', AS_PERSON)
      ]
    };
  }
};

const ApproveInput = z.object({ user_id: z.guid().describe('The user id of the member, as app members lists it') });

type Approving = Planned & StoredCredentialUse & { session: Session; admin: OwnerTarget; member: Membership };

const appMembersApprove: ChangeCommand<typeof ApproveInput, { database: { id: string; name: string }; member: AppMember }, Approving> = {
  name: 'app members approve',
  summary: 'Approve a member of the app of this directory',
  description:
    'Approves a member of the app of the database bound to this directory, as its owner (your app sign-in, from app login). ' +
    `${ACTIVE_WORDS} A member who signed up waits for this unless the app approves new members at once (app members defaults --approved).`,
  effect: 'destructive',
  input: ApproveInput,
  positionals: ['user_id'],
  examples: changeExamples('app members approve 0b6d5c1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e'),
  async plan(input, ctx) {
    personOnly(ctx, 'app members approve', 'acts as the owner of the app, with your app sign-in, and an agent has no part in it');
    const session = await openSession(ctx);
    const admin = await ownerTarget(session, ctx, 'app members approve');
    const member = await readMember(admin, input.user_id, ownerNext(session, ctx, 'app members approve'));
    if (!member) {
      throw new CliError<CliCode>({
        code: 'not-found',
        message: `The app ${admin.database.name} has no member with the user id ${input.user_id}.`,
        hint: `See the members and their user ids with "${CLI_NAME} app members".`,
        exitCode: ExitCode.failure,
        next: [membersStep(ctx)]
      });
    }
    const target = planTarget(admin);
    if (member.isApproved) {
      return { plan: { title: `${input.user_id} is approved already`, message: `= member ${input.user_id}  approved already; nothing changes`, target }, sendsStoredCredential: false, session, admin, member };
    }
    return {
      plan: {
        title: `Approve ${input.user_id} in the app ${admin.database.name}`,
        message: [
          `~ member ${input.user_id}  not approved -> approved`,
          `! ${member.isVerified ? "They become active, and the app's member rules count them." : "They become active once they confirm their email; then the app's member rules count them."}`
        ].join('\n'),
        target
      },
      sendsStoredCredential: false,
      session,
      admin,
      member
    };
  },
  async apply(input, { session, admin, member }, ctx) {
    if (member.isApproved) {
      return { data: { database: admin.database, member: memberOf(member) }, id: input.user_id, text: `${input.user_id} is approved already; nothing changed.`, next: [membersStep(ctx)] };
    }
    const data = (await send(admin, { query: APPROVE, variables: { id: member.id } }, `Approving ${input.user_id} in the app ${admin.database.name}`, ownerNext(session, ctx, 'app members approve'))) as {
      updateAppMembership: { appMembership: Membership };
    };
    const approved = data.updateAppMembership.appMembership;
    return {
      data: { database: admin.database, member: memberOf(approved) },
      id: input.user_id,
      text: `Approved ${input.user_id} in the app ${admin.database.name}: ${approved.isActive ? 'active now' : 'active once they confirm their email'}.`,
      next: [membersStep(ctx)]
    };
  }
};

const DefaultsInput = z.object({
  approved: z.boolean().optional().describe('A new member starts approved (--approved), or waits for app members approve (--no-approved)'),
  verified: z.boolean().optional().describe('A new member starts verified (--verified), or once they confirm their email (--no-verified). They confirm it to sign in either way')
});

type DefaultsChange = Planned & StoredCredentialUse & { session: Session; admin: OwnerTarget; defaults: Defaults; patch: Partial<StartState> };

const appMembersDefaults: ChangeCommand<typeof DefaultsInput, { database: { id: string; name: string }; defaults: StartState }, DefaultsChange> = {
  name: 'app members defaults',
  summary: 'Set what a new member of the app starts with',
  description:
    'Sets whether a new member of the app of the database bound to this directory starts approved and verified, as its owner (your app sign-in, from app login). ' +
    `${ACTIVE_WORDS} It changes no member the app has already; app members shows the current values.`,
  effect: 'destructive',
  input: DefaultsInput,
  examples: changeExamples('app members defaults --approved', { plan: 'See the plan that approves each new member at once' }),
  async plan(input, ctx) {
    personOnly(ctx, 'app members defaults', 'acts as the owner of the app, with your app sign-in, and an agent has no part in it');
    if (input.approved === undefined && input.verified === undefined) {
      throw new CliError<CliCode>({
        code: 'missing-input',
        message: `"${CLI_NAME} app members defaults" changes what a new member starts with, and got neither --approved nor --verified.`,
        hint: `Pass --approved or --no-approved, and --verified or --no-verified. "${CLI_NAME} app members" shows the current values.`,
        exitCode: ExitCode.usage,
        details: { flag: '--approved', missing: ['--approved', '--verified'] },
        next: [membersStep(ctx)]
      });
    }
    const session = await openSession(ctx);
    const admin = await ownerTarget(session, ctx, 'app members defaults');
    const data = (await send(admin, { query: DEFAULTS }, `Reading the membership defaults of the app ${admin.database.name}`, ownerNext(session, ctx, 'app members defaults'))) as {
      appMembershipDefaults: { nodes: Defaults[] };
    };
    const defaults = data.appMembershipDefaults.nodes[0];
    if (!defaults) {
      throw new CliError<CliCode>({
        code: 'not-found',
        message: `The app ${admin.database.name} has no membership defaults to change.`,
        hint: 'Every app the backend makes has them, so check the backend logs.',
        exitCode: ExitCode.failure
      });
    }
    const patch: Partial<StartState> = {
      ...(input.approved !== undefined && input.approved !== defaults.isApproved ? { isApproved: input.approved } : {}),
      ...(input.verified !== undefined && input.verified !== defaults.isVerified ? { isVerified: input.verified } : {})
    };
    const target = planTarget(admin);
    const after = { ...startState(defaults), ...patch };
    const plan = Object.keys(patch).length
      ? {
        title: `New members of the app ${admin.database.name} start ${startsWith(after)}`,
        message: `~ new members  ${startsWith(defaults)} -> ${startsWith(after)}`,
        target
      }
      : { title: `New members of the app ${admin.database.name} start ${startsWith(after)} already`, message: `= new members  ${startsWith(after)} already; nothing changes`, target };
    return { plan, sendsStoredCredential: false, session, admin, defaults, patch };
  },
  async apply(_input, { session, admin, defaults, patch }, ctx) {
    const app = admin.database.name;
    if (Object.keys(patch).length === 0) {
      return { data: { database: admin.database, defaults: startState(defaults) }, text: `New members of the app ${app} start ${startsWith(defaults)} already; nothing changed.`, next: [membersStep(ctx)] };
    }
    const data = (await send(admin, { query: SET_DEFAULTS, variables: { id: defaults.id, patch } }, `Changing the membership defaults of the app ${app}`, ownerNext(session, ctx, 'app members defaults'))) as {
      updateAppMembershipDefault: { appMembershipDefault: Defaults };
    };
    const changed = data.updateAppMembershipDefault.appMembershipDefault;
    return {
      data: { database: admin.database, defaults: startState(changed) },
      text: `New members of the app ${app} start ${startsWith(changed)} now.`,
      next: [membersStep(ctx)]
    };
  }
};

export const appMemberCommands = [appMembers, appMembersAdd, appMembersApprove, appMembersDefaults];

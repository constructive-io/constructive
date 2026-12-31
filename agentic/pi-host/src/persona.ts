// Persona → model, prompt, tools, skills.
//
// The agent module already models all four: `agent_persona.system_prompt` is the
// prompt, `agent_persona.config` is the model/tool preferences, and
// `agent_persona_resource` joins the persona to `agent_resource` rows (kind
// `skill` / `knowledge` / `convention`) in position order. The run reads them;
// it invents none of them, and a persona that names a tool the lane does not
// carry is an error rather than a silent narrowing — an operator who wrote
// `apply_migration` into a persona should hear that the coding lane does not
// offer it.

import { createGraphQLRequestAdapter, type GraphQLClient } from '@agentic-kit/agent-conversation';
import { agent } from '@constructive-io/sdk';

export interface PersonaRow {
  id: string;
  slug: string;
  name: string;
  systemPrompt: string | null;
  config: PersonaConfig | null;
}

/** `agent_persona.config`, as this runner reads it. Unknown keys are ignored. */
export interface PersonaConfig {
  model?: string;
  temperature?: number;
  /** Tool names the persona is allowed to use. Absent means "every tool the lane offers". */
  tools?: string[];
  /** Tool names withheld from the persona, applied after `tools`. */
  excludeTools?: string[];
  maxSteps?: number;
}

export interface SkillResource {
  slug: string;
  title: string;
  kind: string | null;
  body: string;
}

const PERSONA_SELECT = {
  id: true,
  slug: true,
  name: true,
  systemPrompt: true,
  config: true
} as const;
const PERSONA_RESOURCE_SELECT = {
  resource: {
    select: {
      slug: true,
      title: true,
      kind: true,
      body: true,
      isActive: true,
      isArchived: true
    }
  }
} as const;

export class PersonaNotFoundError extends Error {
  constructor(readonly ref: string) {
    super(`no active agent persona for ${ref}`);
    this.name = 'PersonaNotFoundError';
  }
}

export class UnknownPersonaToolError extends Error {
  constructor(
    readonly persona: string,
    readonly missing: string[],
    readonly available: string[]
  ) {
    super(
      `persona ${persona} asks for tool(s) this lane does not offer: ${missing.join(', ')} — available: ${
        available.join(', ') || '(none)'
      }`
    );
    this.name = 'UnknownPersonaToolError';
  }
}

export class PersonaModelUnresolvedError extends Error {
  constructor(readonly persona: string) {
    super(
      `no model for this run: persona ${persona} names none and the deployment ` +
      'carries no default (CODE_TASK_MODEL) — a model this host invented would ' +
      'be billed and refused by a gateway that never routes it'
    );
    this.name = 'PersonaModelUnresolvedError';
  }
}

export interface LoadPersonaInput {
  client: GraphQLClient;
  databaseId: string;
  /** One of the two; the id wins when both are given. */
  personaId?: string | null;
  personaSlug?: string | null;
}

/** The persona row, or null when the run was given neither an id nor a slug. */
export async function loadPersona(input: LoadPersonaInput): Promise<PersonaRow | null> {
  const { client, databaseId, personaId, personaSlug } = input;
  if (!personaId && !personaSlug) return null;

  const { agentPersona } = agent.createClient({ adapter: createGraphQLRequestAdapter(client) });
  const { agentPersona: persona } = await (personaId
    ? agentPersona.findOne({ id: personaId, select: PERSONA_SELECT })
    : agentPersona.findFirst({
      where: { databaseId: { equalTo: databaseId }, slug: { equalTo: personaSlug } },
      select: PERSONA_SELECT
    })).unwrap();
  if (!persona) throw new PersonaNotFoundError(personaId ? `id ${personaId}` : `slug ${personaSlug}`);
  return persona;
}

/** The active `agent_resource` rows attached to a persona, in position order. */
export async function loadPersonaSkills(input: {
  client: GraphQLClient;
  databaseId: string;
  persona: PersonaRow;
}): Promise<SkillResource[]> {
  const { agentPersonaResource } = agent.createClient({
    adapter: createGraphQLRequestAdapter(input.client)
  });
  const data = await agentPersonaResource.findMany({
    where: {
      databaseId: { equalTo: input.databaseId },
      personaId: { equalTo: input.persona.id }
    },
    orderBy: ['POSITION_ASC', 'ID_ASC'],
    select: PERSONA_RESOURCE_SELECT
  }).unwrap();
  const skills: SkillResource[] = [];
  for (const node of data.agentPersonaResources?.nodes ?? []) {
    const resource = node.resource;
    if (!resource || !resource.isActive || resource.isArchived) continue;
    skills.push({
      slug: resource.slug,
      title: resource.title,
      kind: resource.kind ?? null,
      body: resource.body
    });
  }
  return skills;
}

export interface PersonaSelection {
  personaId: string | null;
  model: string;
  systemPrompt: string;
  temperature?: number;
  maxSteps?: number;
  /** Tool names, filtered by the persona's `tools`/`excludeTools`. */
  toolNames: string[];
  skills: SkillResource[];
}

export interface SelectPersonaInput {
  persona: PersonaRow | null;
  skills?: SkillResource[];
  /** Every tool the lane offers, by name. */
  availableToolNames: string[];
  /**
   * The deployment's own configured default, used when the persona names no
   * model. Absent is legal and means "someone must choose": a run billed
   * against a model nobody picked is worse than a run that refuses to start, so
   * a selection with neither raises `PersonaModelUnresolvedError`.
   */
  defaultModel?: string | undefined;
  /** Used when the persona carries no system prompt. */
  defaultSystemPrompt: string;
}

/**
 * Resolve what the run should be configured with. Skill bodies are appended to
 * the prompt — the harness's skill overlay materializes files for hosts that
 * have a filesystem contract with the model; here the prompt is the contract.
 */
export function selectPersona(input: SelectPersonaInput): PersonaSelection {
  const { persona, availableToolNames, defaultModel, defaultSystemPrompt } = input;
  const config = persona?.config ?? {};
  const skills = input.skills ?? [];

  const requested = config.tools;
  if (requested) {
    const missing = requested.filter((name) => !availableToolNames.includes(name));
    if (missing.length > 0) {
      throw new UnknownPersonaToolError(persona?.slug ?? '(none)', missing, availableToolNames);
    }
  }
  const excluded = new Set(config.excludeTools ?? []);
  const toolNames = (requested ?? availableToolNames).filter((name) => !excluded.has(name));

  const model = config.model ?? defaultModel;
  if (!model) throw new PersonaModelUnresolvedError(persona?.slug ?? '(none)');

  const base = persona?.systemPrompt?.trim() || defaultSystemPrompt;
  const systemPrompt = [base, ENDPOINT_GUIDANCE, ...skills.map((skill) => `## ${skill.title}\n\n${skill.body.trim()}`)]
    .filter(Boolean)
    .join('\n\n');

  return {
    personaId: persona?.id ?? null,
    model,
    systemPrompt,
    ...(config.temperature === undefined ? {} : { temperature: config.temperature }),
    ...(config.maxSteps === undefined ? {} : { maxSteps: config.maxSteps }),
    toolNames,
    skills
  };
}

const ENDPOINT_GUIDANCE = [
  'For Constructive API work, configure one platform entry URL per environment and discover database and platform URLs via Api.serviceUrl and PlatformApi.serviceUrl in the typed SDK, or _meta.apis (name, url, kind, tags) on a platform-returned tenant URL.',
  'Never infer endpoint hosts or prefixes, append /graphql, or bake endpoint URLs into .env files, public endpoint variables, or source.',
  'Use codegen EndpointContext: loadEndpoints() reads /.well-known/constructive/config.json from the site origin (gateway in production, CLI context plugin locally); SSR calls defineEndpoints(context) with the projected infrastructure config value.',
  'All bucket, object, and site file uploads use storage, not api. Site metadata, releases, previews, and routes use api / routing_public. The static gateway serves public sites, and published site origins join cors_settings in the server CORS policy. Use Authorization bearer tokens cross-origin, or first-party auth routes for cookies.'
].join(' ');

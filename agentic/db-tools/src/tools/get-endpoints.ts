import { alignColumns, type HarnessTool, strictObject } from '@agentic-kit/harness';
import { z } from 'zod';

import { failedResult, failureText } from '../failure';
import { getHost } from '../host';
import { readProjectBinding } from '../project-binding';
import type { ProjectApi, StoredProject } from '../project-store';
import { contextNameError } from '../run-codegen/endpoints';

const GetEndpointsZod = strictObject('the input', {
  network: z.string().optional().describe('Network to read (default: the active backend context)'),
  app: z.string().optional().describe('App name or database id to read (default: the database this directory is bound to)'),
  name: z.string().optional().describe('Target name to match exactly'),
  kind: z.string().optional().describe('Endpoint kind to match exactly'),
  tags: z.array(z.string()).optional().describe('Tags that must all match; a key without a value matches any value'),
  anyTags: z.array(z.string()).optional().describe('Tags of which at least one must match'),
});
type Params = z.infer<typeof GetEndpointsZod>;

export type EndpointMatch = {
  name: string;
  endpoint: string;
  kind?: string;
  tags?: string[];
};

export type GetEndpointsDetails = {
  success: boolean;
  message: string;
  /** The network the project entry was read from. */
  network?: string;
  /** The store location, for diagnostics. */
  location?: string;
  endpoints: EndpointMatch[];
};

const failure = (why: Parameters<typeof failedResult>[0]) =>
  failedResult<GetEndpointsDetails>(why, { success: false, message: failureText(why), endpoints: [] });

const locationOf = (project: StoredProject) => `projects.json (project ${project.id})`;

/** The project entry that holds `app` on `network`, matched by database id first and by name second. */
function findApi(projects: StoredProject[], network: string, app: string): { project: StoredProject; api: ProjectApi } | null {
  for (const project of projects) {
    const api = project.apis.find((entry) => entry.network === network && (entry.app === app || entry.name === app));
    if (api) return { project, api };
  }
  return null;
}

export const getEndpointsTool: HarnessTool<typeof GetEndpointsZod, GetEndpointsDetails> = {
  name: 'get_endpoints',
  label: 'Get endpoints',
  description:
    'Read the endpoints a project entry embeds for one database, and filter them by name, kind or tag. Defaults to the active network and the database this directory is bound to; another database can be selected by name or id. Read-only; provisioning writes the endpoints, and the entry holds no credentials.',
  promptSnippet: 'get_endpoints: read and filter the endpoints embedded in a project entry. Read-only.',
  parameters: GetEndpointsZod,
  effect: 'read',
  async execute(params: Params, ctx) {
    let projects;
    try {
      projects = getHost().projectStore?.();
    } catch (err) {
      return failure({ code: 'failed', message: `Could not open the shared project store: ${err instanceof Error ? err.message : String(err)}` });
    }
    if (!projects) {
      return failure({ code: 'failed', message: 'This host has no shared project store, so the endpoints of a database cannot be read.' });
    }

    let network: string | null | undefined;
    if (params.network !== undefined) {
      const invalid = contextNameError(params.network);
      if (invalid) return failure({ code: 'invalid-input', message: invalid });
      network = params.network;
    } else {
      try {
        network = getHost().endpointNetwork?.();
      } catch (err) {
        return failure({ code: 'failed', message: `Could not read the active network context: ${err instanceof Error ? err.message : String(err)}` });
      }
      if (!network) {
        return failure({
          code: 'failed',
          message: 'No network context is chosen, so the endpoints of the bound database cannot be read. Choose a backend context, or pass a network name.',
        });
      }
    }

    let found: { project: StoredProject; api: ProjectApi } | null;
    if (params.app !== undefined) {
      try {
        found = findApi(projects.listProjects(), network, params.app);
      } catch (err) {
        return failure({ code: 'failed', message: `The shared project store could not be read: ${err instanceof Error ? err.message : String(err)}` });
      }
      if (!found) {
        return failure({
          code: 'not-bound',
          message: `No app named or with the ID ${params.app} is stored for the ${network} network.`,
          hint: getHost().endpointMissingHint,
        });
      }
    } else {
      const resolved = await readProjectBinding(ctx.cwd, network, projects);
      if (resolved.kind === 'failed') return failure(resolved.failure);
      found = { project: resolved.value.project, api: resolved.value.api };
    }

    const endpoints = found.api.endpoints
      .filter((endpoint) => {
        if (params.name !== undefined && endpoint.name !== params.name) return false;
        if (params.kind !== undefined && (endpoint.kind ?? 'graphql') !== params.kind) return false;
        const tags = endpoint.tags ?? [];
        const hasTag = (tag: string) => (tag.includes(':') ? tags.includes(tag) : tags.some((candidate) => candidate === tag || candidate.startsWith(`${tag}:`)));
        if (params.tags && !params.tags.every(hasTag)) return false;
        if (params.anyTags && !params.anyTags.some(hasTag)) return false;
        return true;
      })
      .map((endpoint) => ({ name: endpoint.name, endpoint: endpoint.url, ...(endpoint.kind !== undefined ? { kind: endpoint.kind } : {}), ...(endpoint.tags !== undefined ? { tags: endpoint.tags } : {}) }));

    const text = endpoints.length
      ? alignColumns([
        ['NAME', 'KIND', 'ENDPOINT', 'TAGS'],
        ...endpoints.map((target) => [target.name, target.kind ?? '', target.endpoint, (target.tags ?? []).join(' ')]),
      ]).join('\n')
      : 'No endpoint matches this query.';
    return {
      content: [{ type: 'text', text }],
      details: {
        success: true,
        message: text,
        network,
        location: locationOf(found.project),
        endpoints,
      },
    };
  },
};

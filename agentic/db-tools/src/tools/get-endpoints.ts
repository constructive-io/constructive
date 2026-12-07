import { alignColumns, type HarnessTool, strictObject } from '@agentic-kit/harness';
import { z } from 'zod';

import { failedResult, failureText } from '../failure';
import { getHost } from '../host';
import { readProjectBinding } from '../project-binding';
import { readAppEndpoints } from '../run-codegen/app-endpoints';
import { contextNameError } from '../run-codegen/endpoints';

const GetEndpointsZod = strictObject('the input', {
  network: z.string().optional().describe('Network context to read (default: the active backend context)'),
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
  /** The network context the app entry was read from. */
  network?: string;
  /** The store location, for diagnostics. */
  location?: string;
  endpoints: EndpointMatch[];
};

const failure = (why: Parameters<typeof failedResult>[0]) =>
  failedResult<GetEndpointsDetails>(why, { success: false, message: failureText(why), endpoints: [] });

export const getEndpointsTool: HarnessTool<typeof GetEndpointsZod, GetEndpointsDetails> = {
  name: 'get_endpoints',
  label: 'Get endpoints',
  description:
    'Read the app endpoints of one app from its network context in the shared store, and filter its tagged endpoints by name, kind or tag. Defaults to the active network and the database this directory is bound to; another context or app can be selected by name or database id. Read-only; linking the database writes it, and it holds no credentials.',
  promptSnippet: "get_endpoints: read and filter the endpoint targets of an app's entry. Read-only.",
  parameters: GetEndpointsZod,
  effect: 'read',
  async execute(params: Params, ctx) {
    let store;
    try {
      store = getHost().endpointStore?.();
    } catch (err) {
      return failure({ code: 'failed', message: `Could not open the app context store: ${err instanceof Error ? err.message : String(err)}` });
    }
    if (!store) {
      return failure({
        code: 'failed',
        message: 'This host has no shared store for app endpoints, so the app context of the bound database cannot be read.',
      });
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
          message: 'No network context is chosen, so the app context of the bound database cannot be read. Choose a backend context, or pass a network name.',
        });
      }
    }

    let app: { id?: string; name?: string } | undefined;
    if (params.app !== undefined) {
      app = { id: params.app };
      try {
        if (!store.getApp(network, app)) app = { name: params.app };
      } catch {
        app = { name: params.app };
      }
    }

    let binding: { id: string } | undefined;
    if (!app) {
      const projects = getHost().projectStore?.();
      if (!projects) {
        return failure({ code: 'failed', message: 'This host has no shared project store, so the database link of this directory cannot be read.' });
      }
      const resolved = await readProjectBinding(ctx.cwd, network, projects);
      if (resolved.kind === 'failed') return failure(resolved.failure);
      binding = { id: resolved.value.databaseId };
    }
    const read = await readAppEndpoints(ctx.cwd, network, store, {
      ...(app ? { app } : {}),
      ...(binding ? { binding } : {}),
    });
    if (read.kind === 'failed') return failure(read.failure);
    const endpoints = read.value.registry
      .filter({ ...(params.name !== undefined ? { name: params.name } : {}), ...(params.kind !== undefined ? { kind: params.kind } : {}), ...(params.tags ? { tags: params.tags } : {}), ...(params.anyTags ? { anyTags: params.anyTags } : {}) })
      .map(({ name, endpoint, kind, tags }) => ({ name, endpoint, ...(kind !== undefined ? { kind } : {}), ...(tags !== undefined ? { tags } : {}) }));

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
        location: read.value.location,
        endpoints,
      },
    };
  },
};

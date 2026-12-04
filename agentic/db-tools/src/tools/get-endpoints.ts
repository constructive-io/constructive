import { alignColumns, type HarnessTool, strictObject } from '@agentic-kit/harness';
import { z } from 'zod';

import { failedResult, failureText, noBackendFailure } from '../failure';
import { getHost, readBackendConfig } from '../host';
import { readEndpointRegistry } from '../run-codegen/endpoint-file';
import { endpointEnvironment } from '../run-codegen/endpoints';

const GetEndpointsZod = strictObject('the input', {
  env: z.string().optional().describe('Environment name (default: the environment of the host backend)'),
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
  environment?: string;
  file?: string;
  endpoints: EndpointMatch[];
};

const failure = (why: Parameters<typeof failedResult>[0]) =>
  failedResult<GetEndpointsDetails>(why, { success: false, message: failureText(why), endpoints: [] });

export const getEndpointsTool: HarnessTool<typeof GetEndpointsZod, GetEndpointsDetails> = {
  name: 'get_endpoints',
  label: 'Get endpoints',
  description:
    "Read the project's endpoints file for one environment and filter its tagged endpoint targets by name, kind or tag. Read-only; the file is written when the database is bound, and holds no credentials.",
  promptSnippet: 'get_endpoints: read and filter the endpoint targets of the project app. Read-only.',
  parameters: GetEndpointsZod,
  effect: 'read',
  async execute(params: Params, ctx) {
    let environment = params.env;
    if (!environment) {
      const host = getHost();
      const backendRead = readBackendConfig(host);
      if (backendRead.kind === 'failed') return failure(backendRead.failure);
      const apiEndpoint = backendRead.value?.apiEndpoint;
      if (!apiEndpoint) return failure(noBackendFailure(host.signInHint));
      try {
        environment = endpointEnvironment(apiEndpoint);
      } catch (err) {
        return failure({ code: 'no-backend', message: `The backend api endpoint is not a URL: ${err instanceof Error ? err.message : String(err)}` });
      }
    }

    const read = await readEndpointRegistry(ctx.cwd, environment);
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
        environment,
        file: read.value.file,
        endpoints,
      },
    };
  },
};

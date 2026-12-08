// The `ToolsHost` a Job can honestly provide.

import type { ToolsHost } from '@agentic-kit/pi/host';
import { type AppEntry, appEntry, derivePlaneEndpoints, type HostEndpointStore } from '@agentic-kit/pi/host';

import { PI_PROJECT_NETWORK, piProjectStore } from './project-context';

export interface PiHostValues {
  userId: string;
  accessToken: string;
  apiKey?: string;
  apiEndpoint?: string;
  modulesEndpoint?: string;
}


/**
 * The endpoint registry a Job can honestly provide. App entries are derived
 * from the Job backend and the process-local project links: no person-owned
 * appstash file exists in the Job container.
 */
function piEndpointStore(apiEndpoint: string | undefined): HostEndpointStore {
  const written = new Map<string, AppEntry>();
  const derived = (network: string, query: { id?: string; name?: string }): AppEntry | null => {
    if (!apiEndpoint || network !== PI_PROJECT_NETWORK) return null;
    for (const project of piProjectStore.listProjects()) {
      for (const api of project.apis) {
        if (api.network !== network) continue;
        if (query.id !== undefined && api.app !== query.id) continue;
        if (query.name !== undefined && project.name !== query.name) continue;
        try {
          return appEntry(api.app, project.name, undefined, derivePlaneEndpoints(apiEndpoint, project.name));
        } catch {
          return null;
        }
      }
    }
    return null;
  };
  return {
    upsertApp(network, app) {
      if (network === PI_PROJECT_NETWORK) written.set(app.id, app);
    },
    removeApp(network, id) {
      if (network === PI_PROJECT_NETWORK) written.delete(id);
    },
    getApp(network, query) {
      for (const app of written.values()) {
        if ((query.id !== undefined && app.id === query.id) || (query.name !== undefined && app.name === query.name)) {
          return { app, location: 'pi endpoint memory' };
        }
      }
      const app = derived(network, query);
      return app ? { app, location: 'pi endpoint memory' } : null;
    },
    listApps(network) {
      const apps = new Map<string, Pick<AppEntry, 'id'>>();
      for (const app of written.values()) apps.set(app.id, { id: app.id });
      for (const project of piProjectStore.listProjects()) {
        for (const api of project.apis) {
          if (api.network === network && derived(network, { id: api.app })) apps.set(api.app, { id: api.app });
        }
      }
      return [...apps.values()];
    }
  };
}

/**
 * A `ToolsHost` built from values.
 *
 * The desktop host reads an Electron singleton; a Job has a token and two
 * endpoints, and nothing else. It offers no preview token, no data-auth broker
 * and no step-up, so the data-plane tools decline cleanly rather than half-work,
 * and no `deliverSecret`, so `create_api_key` refuses to mint a secret that has
 * nowhere safe to go.
 */
export function createPiToolsHost(values: PiHostValues): ToolsHost {
  if (!values.accessToken) throw new Error('a pi tools host needs an access token');
  return {
    account: () => ({
      userId: values.userId,
      accessToken: values.accessToken,
      ...(values.apiKey ? { apiKey: values.apiKey } : {})
    }),
    backendConfig: () => ({
      ...(values.apiEndpoint ? { apiEndpoint: values.apiEndpoint } : {}),
      ...(values.modulesEndpoint ? { modulesEndpoint: values.modulesEndpoint } : {})
    }),
    projectStore: () => piProjectStore,
    endpointStore: () => piEndpointStore(values.apiEndpoint),
    endpointNetwork: () => PI_PROJECT_NETWORK,
    signInHint: 'This run was launched without a usable platform token.'
  };
}

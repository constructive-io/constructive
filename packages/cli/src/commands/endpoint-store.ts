import { appstashEndpointStore } from '@agentic-kit/db-tools';
import { type ConfigStore, stashDirectories } from '@agentic-kit/session';
import path from 'path';

/** The endpoint store over the shared Constructive stash, with context paths for diagnostics. */
export function endpointStoreFor(store: ConfigStore, env: NodeJS.ProcessEnv) {
  const config = stashDirectories(env).find((directory) => path.basename(directory) === 'config');
  return appstashEndpointStore(store, {
    contextPath: (name) => path.join(config, 'contexts', `${name}.json`)
  });
}

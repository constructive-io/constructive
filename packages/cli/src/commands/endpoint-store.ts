import { appstashEndpointStore } from '@agentic-kit/db-tools';
import { type ConfigStore, storeDirs } from '@agentic-kit/session';
import path from 'path';

/** The endpoint store over the shared Constructive stash, with context paths for diagnostics. */
export function endpointStoreFor(store: ConfigStore) {
  return appstashEndpointStore(store, {
    contextPath: (name) => path.join(storeDirs(store).config, 'contexts', `${name}.json`)
  });
}

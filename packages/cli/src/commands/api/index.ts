import type { CommandDefinition } from '@agentic-kit/command';

import { operationCommands } from './operation';
import { schemaCommands } from './schema';

export { ORGANIZATION_TEXT, organizationSteps } from './schema';

export const apiCommands: CommandDefinition[] = [...operationCommands, ...schemaCommands];

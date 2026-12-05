import type { GraphQLSDKConfigTarget } from '../../types/config';
import type { GeneratedDocFile } from './docs-utils';
import { getReadmeHeader } from './docs-utils';

export interface TargetReadmeOptions {
  hasOrm: boolean;
  hasHooks: boolean;
  hasCli: boolean;
  tableCount: number;
  customQueryCount: number;
  customMutationCount: number;
  config: GraphQLSDKConfigTarget;
}

export function generateTargetReadme(
  options: TargetReadmeOptions,
): GeneratedDocFile {
  const {
    hasOrm,
    hasHooks,
    hasCli,
    tableCount,
    customQueryCount,
    customMutationCount,
    config,
  } = options;
  const lines: string[] = [];

  lines.push(...getReadmeHeader('Generated GraphQL SDK'));

  lines.push('## Overview');
  lines.push('');
  lines.push(`- **Tables:** ${tableCount}`);
  lines.push(`- **Custom queries:** ${customQueryCount}`);
  lines.push(`- **Custom mutations:** ${customMutationCount}`);
  lines.push('');

  const generators: string[] = [];
  if (hasOrm) generators.push('ORM');
  if (hasHooks) generators.push('React Query');
  if (hasCli) generators.push('CLI');
  lines.push(`**Generators:** ${generators.join(', ')}`);
  lines.push('');

  lines.push(
    '**Endpoint:** the ORM client and the hooks take an endpoint or adapter from the caller; a generated CLI reads the endpoints of its active context, with the configured endpoint as its default.',
  );
  lines.push('');

  lines.push('## Modules');
  lines.push('');

  if (hasOrm) {
    lines.push('### ORM Client (`./orm`)');
    lines.push('');
    lines.push(
      'Prisma-like ORM client for programmatic GraphQL access.',
    );
    lines.push('');
    lines.push('```typescript');
    lines.push("import { createClient } from './orm';");
    lines.push('');
    lines.push('const db = createClient({');
    lines.push("  endpoint: 'https://api.example.com/graphql',");
    lines.push('});');
    lines.push('```');
    lines.push('');
    lines.push(
      'See [orm/README.md](./orm/README.md) for full API reference.',
    );
    lines.push('');
  }

  if (hasHooks) {
    lines.push('### React Query Hooks (`./hooks`)');
    lines.push('');
    lines.push(
      'Type-safe React Query hooks for data fetching and mutations.',
    );
    lines.push('');
    lines.push('```typescript');
    lines.push("import { configure } from './hooks';");
    lines.push("import { useCarsQuery } from './hooks';");
    lines.push('');
    lines.push("configure({ endpoint: 'https://api.example.com/graphql' });");
    lines.push('```');
    lines.push('');
    lines.push(
      'See [hooks/README.md](./hooks/README.md) for full hook reference.',
    );
    lines.push('');
  }

  if (hasCli) {
    const toolName =
      typeof config.cli === 'object' && config.cli?.toolName
        ? config.cli.toolName
        : 'app';
    lines.push(`### CLI Commands (\`./cli\`)`);
    lines.push('');
    lines.push(
      `inquirerer-based CLI commands for \`${toolName}\`.`,
    );
    lines.push('');
    lines.push(
      'See [cli/README.md](./cli/README.md) for command reference.',
    );
    lines.push('');
  }


  return {
    fileName: 'README.md',
    content: lines.join('\n'),
  };
}

export interface RootRootReadmeTarget {
  name: string;
  output: string;
  generators: string[];
  /** Accepted for the caller's convenience; never printed in the README. */
  endpoint?: string;
}

export function generateRootRootReadme(
  targets: RootRootReadmeTarget[],
): GeneratedDocFile {
  const lines: string[] = [];

  lines.push(...getReadmeHeader('GraphQL SDK'));

  lines.push('## APIs');
  lines.push('');
  lines.push('| API | Generators | Docs |');
  lines.push('|-----|------------|------|');
  for (const target of targets) {
    const gens = target.generators.join(', ');
    lines.push(
      `| ${target.name} | ${gens} | [${target.output}/README.md](${target.output}/README.md) |`,
    );
  }
  lines.push('');
  lines.push(
    'Each module takes its endpoint from the caller or, for a generated CLI, from its active context with the configured endpoint as its default.',
  );
  lines.push('');


  return {
    fileName: 'README.md',
    content: lines.join('\n'),
  };
}

import { type HarnessTool, strictObject, type ToolFailure } from '@agentic-kit/harness';
import { allNodeTypes, policyNodeTypes } from 'node-type-registry';
import { z } from 'zod';

import { fieldsAddedByNodes } from '../access/provisioning';
import { failedResult, suggest } from '../failure';

// The node types the backend's table builder takes in the nodes of a table. It refuses any other type, and the whole
// build with it, so this list follows that builder and not the registry, which has more: a check is a constraint of
// its own, and some types no table takes.
const TABLE_NODE_TYPES = new Set([
  'AuthzColumnSecurity',
  'CheckOwnedRelation',
  'DataArchivable',
  'DataCapabilities',
  'DataCompositeField',
  'DataDirectOwner',
  'DataEntityMembership',
  'DataFileRef',
  'DataForceCurrentUser',
  'DataGenerated',
  'DataHistory',
  'DataI18n',
  'DataId',
  'DataIdentity',
  'DataImmutableFields',
  'DataInflection',
  'DataInheritFromParent',
  'DataJsonb',
  'DataLock',
  'DataMemberOwner',
  'DataOwnedFields',
  'DataOwnershipInEntity',
  'DataPeoplestamps',
  'DataPrincipalstamps',
  'DataPublishable',
  'DataRealtime',
  'DataSlug',
  'DataSoftDelete',
  'DataStatusField',
  'DataTags',
  'DataTimestamps',
  'EventReferral',
  'EventTracker',
  'GuardStepUp',
  'JobTrigger',
  'LimitEnforceAggregate',
  'LimitEnforceCounter',
  'LimitEnforceFeature',
  'LimitEnforceRate',
  'LimitTrackUsage',
  'LimitWarningAggregate',
  'LimitWarningCounter',
  'LimitWarningRate',
  'ProcessChunks',
  'ProcessCustom',
  'ProcessExtraction',
  'ProcessFileEmbedding',
  'ProcessImageEmbedding',
  'ProcessImageVersions',
  'SearchBm25',
  'SearchFullText',
  'SearchSpatial',
  'SearchSpatialAggregate',
  'SearchTrgm',
  'SearchUnified',
  'SearchVector',
]);

const REGISTRY = new Map(allNodeTypes.map((node) => [node.name, node]));
const POLICY_TYPES = new Set(policyNodeTypes.map((node) => node.name));

/** The call that lists the node types a table takes. */
export const DESCRIBE_NODE_TYPES = suggest('describe_node_type', {}, 'See the node types a table takes, with their parameters');

/** Why a table cannot take a node of `type`, in words, or null when the backend builds a table with it. */
export function nodeTypeProblem(type: string): string | null {
  if (TABLE_NODE_TYPES.has(type)) return null;
  const node = REGISTRY.get(type);
  if (node?.category === 'check') {
    return `${type} is a check constraint, not a node: give it in the check_constraints of the table in a blueprint, as {"$type": "${type}", "name": "<constraint name>", "data": {...}}.`;
  }
  if (POLICY_TYPES.has(type)) return `${type} is a rule type, not a node: give it as a rule of the table.`;
  if (node) return `The backend builds no table with ${type}, so no table can take it.`;
  return `${type} is not a node type.`;
}

/** A failure that names each node of the tables that no table can take, or null. */
export function tableNodeProblems(tables: ReadonlyArray<{ table_name?: string; nodes?: unknown }>): ToolFailure | null {
  const problems = tables.flatMap((table) =>
    (Array.isArray(table.nodes) ? table.nodes : []).flatMap((node) => {
      const type = typeof node === 'string' ? node : (node as { $type?: unknown } | null)?.$type;
      const problem = typeof type === 'string' ? nodeTypeProblem(type) : null;
      return problem ? [`Table "${table.table_name ?? 'of the module'}": ${problem}`] : [];
    }),
  );
  if (problems.length === 0) return null;
  return {
    code: 'invalid-input',
    message: problems.join(' '),
    hint: 'Give a table only the node types the backend builds a table with.',
    calls: [DESCRIBE_NODE_TYPES],
  };
}

const DescribeNodeTypeZod = strictObject('the input', {
  type: z.string().optional().describe('One node type to describe in full; every node type a table takes, in short, when left out'),
});

/** A column a node adds with its defaults; `columns` is null when these tools do not know them. */
type NodeColumn = { name: string; type: string; required: boolean };
type NodeTypeSummary = { name: string; description: string; columns: NodeColumn[] | null };
type NodeTypeDetail = NodeTypeSummary & { parameterSchema: unknown };

function columnsOf(type: string): NodeColumn[] | null {
  const { fields, unknown } = fieldsAddedByNodes([type]);
  return unknown.length ? null : fields.map((column) => ({ name: column.name, type: column.type, required: !column.nullable }));
}

const columnsText = (columns: NodeColumn[] | null): string =>
  columns === null ? 'not known before its parameters are given' : columns.map((column) => `${column.name} ${column.type}`).join(', ') || 'none';

export const describeNodeTypeTool: HarnessTool<typeof DescribeNodeTypeZod, { types?: NodeTypeSummary[]; type?: NodeTypeDetail }> = {
  name: 'describe_node_type',
  label: 'Describe node type',
  description:
    'Describe the node types a table takes in its nodes: with no type, each one with what it does and the columns it adds; with a type, also its parameters (JSON Schema). Read-only.',
  promptSnippet: 'describe_node_type: the node types a table takes, and the parameters of one. Read-only.',
  parameters: DescribeNodeTypeZod,
  effect: 'read',
  async execute(params) {
    if (!params.type) {
      const types = allNodeTypes.filter((node) => TABLE_NODE_TYPES.has(node.name)).map((node) => ({ name: node.name, description: node.description, columns: columnsOf(node.name) }));
      const text = types.map((type) => `${type.name} (adds columns: ${columnsText(type.columns)}): ${type.description}`).join('\n');
      return { content: [{ type: 'text', text }], details: { types } };
    }
    const problem = nodeTypeProblem(params.type);
    if (problem) return failedResult({ code: 'invalid-input', message: problem, calls: [DESCRIBE_NODE_TYPES] }, {});
    const node = REGISTRY.get(params.type);
    const type: NodeTypeDetail = { name: node.name, description: node.description, columns: columnsOf(node.name), parameterSchema: node.parameter_schema };
    const text = [
      `${node.name}: ${node.description}`,
      `adds columns: ${columnsText(type.columns)}`,
      `parameters: ${JSON.stringify(node.parameter_schema.properties ?? {})}`,
    ].join('\n');
    return { content: [{ type: 'text', text }], details: { type } };
  },
};

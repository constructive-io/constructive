import type { AnyHarnessTool, ConstructiveGateDeps } from '@agentic-kit/harness';

import { prewarmAppWorkspaceForHost, type RunCommand } from './app-workspace';
import { resolveDataToken, resolveProjectContext } from './context';
import { constructiveGateDeps } from './gate';
import { type ToolsHost, withToolsHost } from './host';
import { constructiveDbTools, servedTools } from './tools';

export { constructiveDbTools };

/** Bind a host for this set of tools and its context, leaving the process host unchanged. */
export function createDbTools({ host }: { host: ToolsHost }): DbToolsInstance {
  const bind = <Args extends unknown[], Result>(work: (...args: Args) => Result) =>
    (...args: Args): Result => withToolsHost(host, () => work(...args));
  const tools: readonly AnyHarnessTool[] = constructiveDbTools.map((tool) => ({
    ...tool,
    execute: bind((params, ctx) => tool.execute(params, ctx)),
  }));
  return {
    tools,
    resolveProjectContext: bind(resolveProjectContext),
    resolveDataToken: bind(resolveDataToken),
    constructiveGateDeps: (...args: Parameters<typeof constructiveGateDeps>) => {
      const deps = constructiveGateDeps(...args);
      return {
        ...deps,
        precondition: bind(deps.precondition),
        resolveTemplatePreview: bind(deps.resolveTemplatePreview),
      };
    },
    prewarmAppWorkspace: bind((cwd: string, exec?: RunCommand) => prewarmAppWorkspaceForHost(host, cwd, exec)),
  };
}

export type DbToolsInstance = {
  tools: readonly AnyHarnessTool[];
  resolveProjectContext: typeof resolveProjectContext;
  resolveDataToken: typeof resolveDataToken;
  constructiveGateDeps: (...args: Parameters<typeof constructiveGateDeps>) => ConstructiveGateDeps;
  prewarmAppWorkspace(cwd: string, exec?: RunCommand): Promise<{ ok: boolean; out: string }>;
};

export {
  ACCESS_CHECKS,
  type AccessCheck,
  type AccessFinding,
  accessFindings,
  type AccessOperation,
  ADDED_FIELDS,
  type AddedColumn,
  type AddedDefault,
  type AddedField,
  BUILT_IN_SCOPES,
  checkRule,
  type ColumnGap,
  columnGaps,
  type ColumnRead,
  columnsReadByPolicies,
  type DataNodeNeed,
  dataNodesForPolicies,
  defaultFills,
  DERIVED_KEYS,
  explainPolicy,
  fieldsAddedByNodes,
  type MembershipScope,
  type NeededDataNode,
  POLICY_ROLES,
  POLICY_WORDS,
  policyDifference,
  type PolicyWordsTemplate,
  type ResolvedPolicy,
  resolveEntityTypes,
  ROW_ID,
  type RuleProblem,
  TABLE_NEEDS,
  type TableAccessInput,
  type TableField,
  type TableKind,
  type TablePolicy,
  tablePolicyFromBlueprint,
  type TablePrivilege,
} from './access';
export { expandBlueprintDefaults } from './blueprint/blueprint-defaults';
export {
  type AccessPolicy,
  AccessPolicyZod,
  AuthzTypeZod,
  type Blueprint,
  blueprintDefinitionShape,
  blueprintProblems,
  BlueprintZod,
  COLUMN_LIMIT_NODE,
  type FieldBlueprint,
  type TableBlueprint,
} from './blueprint/blueprint-schema';
export { fieldTypeToTypeName, toFieldDefault, toFieldType } from './blueprint/field-type';
export { isInternalPolicy } from './blueprint/internal-policies';
export {
  BlueprintBuildError,
  buildBlueprint,
  CONSTRUCTION_DEADLINE_MS,
  type ConstructionTableMap,
  type StoredBuildError,
  waitForConstruction,
  type WaitForConstructionOptions,
} from './blueprint-construction';
export {
  appTokenExpiry,
  CONTEXT_ENV_KEYS,
  CONTEXT_ENV_PREFIX,
  type ContextEnvKey,
  type ContextSource,
  fromEnvironment,
  type ModulesClient,
  type ProjectContext,
  type ProjectContextFailureCode,
  resolveDataToken,
  resolveProjectContext,
  type ResolveResult,
} from './context';
export {
  awaitDataPlane,
  type AwaitDataPlaneOptions,
  awaitTenantEndpoints,
  type AwaitTenantEndpointsOptions,
  DATA_PLANE_GRACE_MS,
  DATA_PLANE_PROVISION_DEADLINE_MS,
  type DatabaseProbe,
  type DatabaseSchemaProbe,
  type DataPlaneWait,
  probeBoundDatabase,
  probeDatabase,
  probeDatabaseDataPlane,
  probeDatabaseSchemas,
  probeEndpointAnswer,
  type TenantEndpoint,
  type TenantEndpointsWait,
  type UnansweredEndpoint,
  type UnreachableCause,
} from './db-probe';
export { failureFromErrors,type FailureMeaning,passwordMeetsStepUp,stepUpWords } from './failure';
export { constructiveGateDeps, type ConstructiveGateResolvers } from './gate';
export { type GenerationCast, type GenerationExpression, generationFormula, type GenerationStorage, type GenerationWhen } from './generated-field';
export {
  answerText,
  type BackendErrorKind,
  backendFetch,
  backendRequest,
  classifyBackendErrors,
  type HttpGraphQLResponse,
  NoAnswerError,
  postGraphQL,
  retryAfterSeconds,
  statusAdapter,
  type TransportFailure,
  transportFailure,
  withRequestSignal,
} from './graphql-http';
export { type PostGraphQLArgs } from './graphql-http';
export {
  type ActiveDataToken,
  type ComputedFormulas,
  configureHost,
  type DataAuthBroker,
  DEFAULT_DATA_TOKEN_SKEW_MS,
  getHost,
  type HostAccount,
  type HostBackendConfig,
  type HostProvisionOverlay,
  noBackendReason,
  type PreviewToken,
  type SecretDelivery,
  type StepUpRequest,
  type ToolsHost,
  withToolsHost,
} from './host';
export {
  projectBindingFromFile,
  type ProjectBindingRead,
  readProjectBinding,
} from './project-binding';
export {
  type ArchivedEntry,
  type PendingTicket,
  PROJECT_FILE,
  type ProjectFile,
  readProjectFile,
  updateProjectFile,
} from './project-file';
export {
  branchDatabaseName,
  type HostProjectStore,
  type ProjectApi,
  type ProjectApiEndpoint,
  type ProjectEntryInput,
  type ProjectScope,
  type StoredProject,
  upsertProjectApi,
} from './project-store';
export {
  loadProvisionManifest,
  parseProvisionManifest,
  PROVISION_MANIFEST_FILE,
  type ProvisionManifest,
} from './provision-database/manifest';
export {
  allModulePresets,
  DEFAULT_PROVISION_PRESET,
  getModulePreset,
  type ModulePreset,
  type ProvisionModule,
  SITE_HOSTING_MODULES,
} from './provision-database/presets';
export {
  provisionDatabase,
  type ProvisionDatabaseDetails,
  type ProvisionFailureCode,
  type ProvisionInput,
} from './provision-database/provision';
export type { ProvisionStage } from './provision-database/request-database';
export {
  moduleKey,
  type ProvisionOverlay,
  resolveProvisionModules,
} from './provision-database/resolve';
export { checkSelector, ONE_SELECTOR } from './records/delete-selection';
export { type RecordsDetails } from './records/rows';
export {
  contextNameError,
  type EndpointContext,
  endpointContextFromApi,
  endpointMissingHint,
  type EndpointsCache,
  endpointsCacheFromApi,
  endpointsFromApiRows,
  type EndpointTarget,
  type EndpointTargetName,
  type EndpointTargets,
  fetchDatabaseEndpoints,
  projectApiEndpoints,
  projectApiEntry,
  refreshBoundProjectEndpoints,
} from './run-codegen/endpoints';
export {
  accessOf,
  type ColumnDefault,
  type ColumnGeneration,
  type FkAction,
  type ModelColumn,
  type ModelForeignKey,
  type ModelPolicy,
  type ModelTable,
  type ObjectCategory,
  readSchemaModel,
  type SchemaModel,
  SchemaReadError,
  type TableAccess,
} from './schema-model';
export { waitForSchema, type WaitForSchemaOptions } from './schema-settle';
export { accessState, asWritten, grantWords, planRule, ruleWords, type TableFinding, type WrittenRule } from './table-access';
export { toolSchema } from './tool-schema';
export { type ExplainedRule, type ExplainedTable } from './tools/access';
export { type AddPoliciesDetails } from './tools/add-policies';
export { type AddRelationDetails } from './tools/add-relation';
export { type CreateApiKeyDetails } from './tools/create-api-key';
export { type DescribeSchemaDetails } from './tools/describe-schema';
export { type EntityTypesDetails, type EntityTypeSummary } from './tools/entity-types';
export { checkRowsOrWhere, type ListRecordsDetails, ROWS_OR_WHERE } from './tools/list-records';
export { type MutationDetails } from './tools/mutations';
export { TABLE_NODE_TYPES } from './tools/node-types';
export { type ProvisionBlueprintDetails } from './tools/provision-blueprint';
export { type RunCodegenDetails, type RunCodegenTimings } from './tools/run-codegen';
export { type CreateTemplateDetails, createTemplatePreviewTables, type ListTemplatesDetails, type TemplateDetails } from './tools/templates';
export const {
  addPoliciesTool,
  addRecordsTool,
  addRelationTool,
  applyTemplateTool,
  createApiKeyTool,
  createEntityTypeTool,
  createFieldTool,
  createTemplateTool,
  deleteEntityTypeTool,
  deleteFieldTool,
  deleteRecordsTool,
  deleteTableTool,
  deleteTemplateTool,
  describeNodeTypeTool,
  describePolicyTypeTool,
  describeSchemaTool,
  explainAccessTool,
  getEndpointsTool,
  listEntityTypesTool,
  listRecordsTool,
  listTemplatesTool,
  provisionBlueprintTool,
  provisionDatabaseTool,
  replaceDatabaseTool,
  retypeFieldTool,
  runCodegenTool,
  setAccessTool,
  setColumnGuardTool,
  updateFieldTool,
  updateRecordsTool,
  updateTemplateTool
} = servedTools;

export default constructiveDbTools;

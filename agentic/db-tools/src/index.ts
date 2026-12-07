import type { AnyHarnessTool } from '@agentic-kit/harness';

import { configureHost, type ToolsHost } from './host';
import { constructiveDbTools, servedTools } from './tools';

export { constructiveDbTools };

/** Configure the host and get the tools in one call. */
export function createConstructiveDbTools(host: ToolsHost): readonly AnyHarnessTool[] {
  configureHost(host);
  return constructiveDbTools;
}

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
  blueprintProblems,
  BlueprintZod,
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
  readConstructionFailure,
  waitForConstruction,
  type WaitForConstructionOptions,
} from './blueprint-construction';
export {
  CONTEXT_ENV_KEYS,
  CONTEXT_ENV_PREFIX,
  type ContextEnvKey,
  type ContextSource,
  deriveSubdomainEndpoint,
  fromEnvironment,
  type ModulesClient,
  type ProjectContext,
  type ProjectContextFailureCode,
  resolveDataToken,
  resolveProjectContext,
  type ResolveResult,
} from './context';
export {
  type DatabaseProbe,
  probeBoundDatabase,
  probeDatabase,
  type UnreachableCause,
} from './db-probe';
export { failureFromErrors,type FailureMeaning } from './failure';
export { constructiveGateDeps, type ConstructiveGateResolvers } from './gate';
export {
  type BackendErrorKind,
  classifyBackendErrors,
  type HttpGraphQLResponse,
  postGraphQL,
  statusAdapter,
} from './graphql-http';
export { type PostGraphQLArgs } from './graphql-http';
export {
  type ActiveDataToken,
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
} from './host';
export {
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
  type AppstashProjectStore,
  appstashProjectStore,
  type HostProjectStore,
  type ProjectApiLink,
  removeProjectLink,
  type StoredProject,
  upsertProjectLink,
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
} from './provision-database/presets';
export {
  provisionDatabase,
  type ProvisionDatabaseDetails,
  type ProvisionFailureCode,
  type ProvisionInput,
} from './provision-database/provision';
export {
  moduleKey,
  type ProvisionOverlay,
  resolveProvisionModules,
} from './provision-database/resolve';
export { type RecordsDetails } from './records/rows';
export {
  type EndpointRegistryRead,
  readAppEndpoints,
} from './run-codegen/app-endpoints';
export {
  type AppstashContextStore,
  appstashEndpointStore,
  type HostEndpointStore,
  InvalidAppContextError,
} from './run-codegen/endpoint-store';
export {
  type AppEndpoint,
  type AppEntry,
  appEntry,
  contextNameError,
  derivePlaneEndpoints,
  type EndpointContext,
  endpointContextFromApp,
  type EndpointsCache,
  endpointsCacheFromApp,
  type EndpointTarget,
  type EndpointTargetName,
  type EndpointTargets,
} from './run-codegen/endpoints';
export {
  accessOf,
  type ColumnDefault,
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
export { accessState, asWritten, grantWords, planRule, ruleWords, type WrittenRule } from './table-access';
export { toolSchema } from './tool-schema';
export { type ExplainedRule, type ExplainedTable } from './tools/access';
export { type AddPoliciesDetails } from './tools/add-policies';
export { type AddRelationDetails } from './tools/add-relation';
export { type CreateApiKeyDetails } from './tools/create-api-key';
export { type DescribeSchemaDetails } from './tools/describe-schema';
export { type EntityTypesDetails, type EntityTypeSummary } from './tools/entity-types';
export { type MutationDetails } from './tools/mutations';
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
  describePolicyTypeTool,
  describeSchemaTool,
  explainAccessTool,
  getEndpointsTool,
  listEntityTypesTool,
  listTemplatesTool,
  provisionBlueprintTool,
  provisionDatabaseTool,
  replaceDatabaseTool,
  retypeFieldTool,
  runCodegenTool,
  setAccessTool,
  updateFieldTool,
  updateRecordsTool,
  updateTemplateTool
} = servedTools;

export default constructiveDbTools;

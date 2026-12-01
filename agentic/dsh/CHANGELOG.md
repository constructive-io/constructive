# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.10.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.10.3...@agentic-kit/dsh@0.10.4) (2026-12-01)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.10.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.10.2...@agentic-kit/dsh@0.10.3) (2026-11-30)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.10.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.10.1...@agentic-kit/dsh@0.10.2) (2026-11-30)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.10.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.10.0...@agentic-kit/dsh@0.10.1) (2026-11-29)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.10.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.54...@agentic-kit/dsh@0.10.0) (2026-11-28)

### Bug Fixes

- **agentic:** preserve approved table identity and blueprint access plans ([9e5253e](https://github.com/constructive-io/constructive/commit/9e5253ea3aca3041369b2833c5cc695560b0fb03))

- feat(agentic)!: the tools layer: plain words and closed schemas in the registry, one rule shape and one effect per tool ([ef140ab](https://github.com/constructive-io/constructive/commit/ef140ab545a0693079de7804e6601a745d004f61))

### Features

- **agentic:** a plan reads as one change list, and the tools print tables ([36ac3bb](https://github.com/constructive-io/constructive/commit/36ac3bbe8231da2d5791b066e0765303a7a11013))

### BREAKING CHANGES

- every Authz parameter_schema refuses a key it does not
  list, and the membership nodes require a team kind or a member list. In
  the generated types, AuthzCompositeParams has no BoolExpr (write AND, OR
  or NOT), membership_type is a number (name a team kind with entity_type),
  and AuthzValueExistsParams and AuthzValueMatchParams require join.

the blueprint exports leave @agentic-kit/harness.
Blueprint, BlueprintZod, FieldBlueprint, TableBlueprint,
expandBlueprintDefaults, fieldTypeToTypeName, toFieldType, toFieldDefault
and isInternalPolicy come from @agentic-kit/db-tools; BlueprintDefinition,
FieldType and FieldDefault come from node-type-registry; the policy
provisioning helpers (POLICY_PROVISIONING_CONFIG, buildNodeData and the
rest) and MUTATING_DB_TOOLS are removed.
GateHost.confirmTool(toolCallId, title, message, preview, target) takes
the preview and the target as required arguments. ConstructiveGateDeps is
{ effectOf, precondition }: precondition returns GateReadiness (blocked
with a failure, or ready with a target), in place of isProjectRunnable,
hasDataToken and gatedTools. GatePolicy.resolvePrompt returns a
GateDecision. GateResult may carry a failure. ConfirmPrompt has a
required target. A PlanRule has $type and policy_role. pi's
ConfirmGateDeps is Partial<ConstructiveGateResolvers>. run-log-gate's
gatePrompt is gatePrompt(title, message, target), and RunLogGateRequest
has a required target.
Stored rules are read in the write shape: describe_schema's policyRules
and every rule explain_access returns hold $type and policy_role and leave
out the readOnly keys (stored parse trees and resolved member lists
included).
Tools: manage_entity_types is replaced by list_entity_types,
create_entity_type and delete_entity_type; provision_database loses
reprovision (use replace_database); update_field loses new_type (use
retype_field); an add_policies rule is a BlueprintPolicy ($type,
privileges, permissive, policy_role, policy_name, data) in place of
policy_type, operations, role_name, is_permissive, data and node_data.

## [0.9.54](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.53...@agentic-kit/dsh@0.9.54) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.53](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.52...@agentic-kit/dsh@0.9.53) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.52](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.51...@agentic-kit/dsh@0.9.52) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.51](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.50...@agentic-kit/dsh@0.9.51) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.50](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.49...@agentic-kit/dsh@0.9.50) (2026-11-24)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.49](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.48...@agentic-kit/dsh@0.9.49) (2026-11-23)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.48](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.47...@agentic-kit/dsh@0.9.48) (2026-11-23)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.47](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.46...@agentic-kit/dsh@0.9.47) (2026-11-23)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.46](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.45...@agentic-kit/dsh@0.9.46) (2026-11-22)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.45](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.44...@agentic-kit/dsh@0.9.45) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.44](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.43...@agentic-kit/dsh@0.9.44) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.43](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.42...@agentic-kit/dsh@0.9.43) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.42](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.41...@agentic-kit/dsh@0.9.42) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.41](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.40...@agentic-kit/dsh@0.9.41) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.40](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.39...@agentic-kit/dsh@0.9.40) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.39](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.38...@agentic-kit/dsh@0.9.39) (2026-11-19)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.38](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.37...@agentic-kit/dsh@0.9.38) (2026-11-19)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.37](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.36...@agentic-kit/dsh@0.9.37) (2026-11-18)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.36](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.35...@agentic-kit/dsh@0.9.36) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.35](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.34...@agentic-kit/dsh@0.9.35) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.34](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.33...@agentic-kit/dsh@0.9.34) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.33](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.32...@agentic-kit/dsh@0.9.33) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.32](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.31...@agentic-kit/dsh@0.9.32) (2026-11-16)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.31](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.30...@agentic-kit/dsh@0.9.31) (2026-11-16)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.30](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.29...@agentic-kit/dsh@0.9.30) (2026-11-16)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.29](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.28...@agentic-kit/dsh@0.9.29) (2026-11-14)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.28](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.27...@agentic-kit/dsh@0.9.28) (2026-11-12)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.27](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.26...@agentic-kit/dsh@0.9.27) (2026-11-11)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.26](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.25...@agentic-kit/dsh@0.9.26) (2026-11-11)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.25](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.24...@agentic-kit/dsh@0.9.25) (2026-11-11)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.24](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.23...@agentic-kit/dsh@0.9.24) (2026-11-10)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.23](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.22...@agentic-kit/dsh@0.9.23) (2026-11-09)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.22](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.21...@agentic-kit/dsh@0.9.22) (2026-11-09)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.21](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.20...@agentic-kit/dsh@0.9.21) (2026-11-08)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.20](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.19...@agentic-kit/dsh@0.9.20) (2026-11-06)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.19](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.18...@agentic-kit/dsh@0.9.19) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.18](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.17...@agentic-kit/dsh@0.9.18) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.17](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.16...@agentic-kit/dsh@0.9.17) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.16](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.15...@agentic-kit/dsh@0.9.16) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.15](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.14...@agentic-kit/dsh@0.9.15) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.14](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.13...@agentic-kit/dsh@0.9.14) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.13](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.12...@agentic-kit/dsh@0.9.13) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.12](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.11...@agentic-kit/dsh@0.9.12) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.11](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.10...@agentic-kit/dsh@0.9.11) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.10](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.9...@agentic-kit/dsh@0.9.10) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.9](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.8...@agentic-kit/dsh@0.9.9) (2026-11-03)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.7...@agentic-kit/dsh@0.9.8) (2026-11-01)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.6...@agentic-kit/dsh@0.9.7) (2026-10-29)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.5...@agentic-kit/dsh@0.9.6) (2026-10-29)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.4...@agentic-kit/dsh@0.9.5) (2026-10-28)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.3...@agentic-kit/dsh@0.9.4) (2026-10-28)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.2...@agentic-kit/dsh@0.9.3) (2026-10-27)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.1...@agentic-kit/dsh@0.9.2) (2026-10-26)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.9.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.9.0...@agentic-kit/dsh@0.9.1) (2026-10-26)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.9.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.8...@agentic-kit/dsh@0.9.0) (2026-10-24)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.7...@agentic-kit/dsh@0.8.8) (2026-10-23)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.6...@agentic-kit/dsh@0.8.7) (2026-10-22)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.5...@agentic-kit/dsh@0.8.6) (2026-10-19)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.4...@agentic-kit/dsh@0.8.5) (2026-10-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.3...@agentic-kit/dsh@0.8.4) (2026-10-16)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.2...@agentic-kit/dsh@0.8.3) (2026-10-16)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.1...@agentic-kit/dsh@0.8.2) (2026-10-15)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.8.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.8.0...@agentic-kit/dsh@0.8.1) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.8.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.16...@agentic-kit/dsh@0.8.0) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.16](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.15...@agentic-kit/dsh@0.7.16) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.15](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.14...@agentic-kit/dsh@0.7.15) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.14](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.13...@agentic-kit/dsh@0.7.14) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.13](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.12...@agentic-kit/dsh@0.7.13) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.12](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.11...@agentic-kit/dsh@0.7.12) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.11](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.10...@agentic-kit/dsh@0.7.11) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.10](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.9...@agentic-kit/dsh@0.7.10) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.9](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.8...@agentic-kit/dsh@0.7.9) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.7...@agentic-kit/dsh@0.7.8) (2026-10-12)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.6...@agentic-kit/dsh@0.7.7) (2026-10-12)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.5...@agentic-kit/dsh@0.7.6) (2026-10-07)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.4...@agentic-kit/dsh@0.7.5) (2026-10-02)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.3...@agentic-kit/dsh@0.7.4) (2026-09-30)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.2...@agentic-kit/dsh@0.7.3) (2026-09-24)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.1...@agentic-kit/dsh@0.7.2) (2026-09-19)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.7.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.7.0...@agentic-kit/dsh@0.7.1) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.7.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.6.1...@agentic-kit/dsh@0.7.0) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.6.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.6.0...@agentic-kit/dsh@0.6.1) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.6.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.5.0...@agentic-kit/dsh@0.6.0) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.5.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.13...@agentic-kit/dsh@0.5.0) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.13](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.12...@agentic-kit/dsh@0.4.13) (2026-09-15)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.12](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.11...@agentic-kit/dsh@0.4.12) (2026-09-08)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.11](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.10...@agentic-kit/dsh@0.4.11) (2026-09-06)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.10](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.9...@agentic-kit/dsh@0.4.10) (2026-09-05)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.9](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.8...@agentic-kit/dsh@0.4.9) (2026-09-04)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.7...@agentic-kit/dsh@0.4.8) (2026-09-03)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.6...@agentic-kit/dsh@0.4.7) (2026-09-01)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.5...@agentic-kit/dsh@0.4.6) (2026-09-01)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.4...@agentic-kit/dsh@0.4.5) (2026-08-31)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.3...@agentic-kit/dsh@0.4.4) (2026-08-28)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.2...@agentic-kit/dsh@0.4.3) (2026-08-28)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.1...@agentic-kit/dsh@0.4.2) (2026-08-28)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.4.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.4.0...@agentic-kit/dsh@0.4.1) (2026-08-27)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.4.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.3.0...@agentic-kit/dsh@0.4.0) (2026-08-25)

**Note:** Version bump only for package @agentic-kit/dsh

# [0.3.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.2.1...@agentic-kit/dsh@0.3.0) (2026-08-24)

**Note:** Version bump only for package @agentic-kit/dsh

## [0.2.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/dsh@0.2.0...@agentic-kit/dsh@0.2.1) (2026-08-19)

**Note:** Version bump only for package @agentic-kit/dsh

# 0.2.0 (2026-08-19)

### Features

- **agentic:** a dsh adapter beside the pi one ([0cdd6de](https://github.com/constructive-io/constructive/commit/0cdd6de3db842bff8e66c92b1daebc0fa15e70e6))

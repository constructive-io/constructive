# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.8.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.8.3...@agentic-kit/pi-host@0.8.4) (2026-12-01)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.8.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.8.2...@agentic-kit/pi-host@0.8.3) (2026-11-30)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.8.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.8.1...@agentic-kit/pi-host@0.8.2) (2026-11-30)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.8.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.8.0...@agentic-kit/pi-host@0.8.1) (2026-11-29)

**Note:** Version bump only for package @agentic-kit/pi-host

# [0.8.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.55...@agentic-kit/pi-host@0.8.0) (2026-11-28)

- feat(agentic)!: the tools layer: plain words and closed schemas in the registry, one rule shape and one effect per tool ([ef140ab](https://github.com/constructive-io/constructive/commit/ef140ab545a0693079de7804e6601a745d004f61))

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

## [0.7.55](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.54...@agentic-kit/pi-host@0.7.55) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.54](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.53...@agentic-kit/pi-host@0.7.54) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.53](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.52...@agentic-kit/pi-host@0.7.53) (2026-11-26)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.52](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.51...@agentic-kit/pi-host@0.7.52) (2026-11-26)

### Bug Fixes

- **agentic:** never write the account bearer into the project .env ([#2075](https://github.com/constructive-io/constructive/issues/2075)) ([86cda2e](https://github.com/constructive-io/constructive/commit/86cda2ef91520c2adcc162cb913cfe74459f53b5))

## [0.7.51](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.50...@agentic-kit/pi-host@0.7.51) (2026-11-24)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.50](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.49...@agentic-kit/pi-host@0.7.50) (2026-11-24)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.49](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.48...@agentic-kit/pi-host@0.7.49) (2026-11-23)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.48](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.47...@agentic-kit/pi-host@0.7.48) (2026-11-23)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.47](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.46...@agentic-kit/pi-host@0.7.47) (2026-11-23)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.46](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.45...@agentic-kit/pi-host@0.7.46) (2026-11-22)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.45](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.44...@agentic-kit/pi-host@0.7.45) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.44](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.43...@agentic-kit/pi-host@0.7.44) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.43](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.42...@agentic-kit/pi-host@0.7.43) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.42](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.41...@agentic-kit/pi-host@0.7.42) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.41](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.40...@agentic-kit/pi-host@0.7.41) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.40](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.39...@agentic-kit/pi-host@0.7.40) (2026-11-21)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.39](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.38...@agentic-kit/pi-host@0.7.39) (2026-11-19)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.38](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.37...@agentic-kit/pi-host@0.7.38) (2026-11-19)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.37](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.36...@agentic-kit/pi-host@0.7.37) (2026-11-18)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.36](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.35...@agentic-kit/pi-host@0.7.36) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.35](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.34...@agentic-kit/pi-host@0.7.35) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.34](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.33...@agentic-kit/pi-host@0.7.34) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.33](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.32...@agentic-kit/pi-host@0.7.33) (2026-11-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.32](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.31...@agentic-kit/pi-host@0.7.32) (2026-11-16)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.31](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.30...@agentic-kit/pi-host@0.7.31) (2026-11-16)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.30](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.29...@agentic-kit/pi-host@0.7.30) (2026-11-16)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.29](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.28...@agentic-kit/pi-host@0.7.29) (2026-11-14)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.28](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.27...@agentic-kit/pi-host@0.7.28) (2026-11-12)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.27](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.26...@agentic-kit/pi-host@0.7.27) (2026-11-11)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.26](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.25...@agentic-kit/pi-host@0.7.26) (2026-11-11)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.25](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.24...@agentic-kit/pi-host@0.7.25) (2026-11-11)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.24](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.23...@agentic-kit/pi-host@0.7.24) (2026-11-10)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.23](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.22...@agentic-kit/pi-host@0.7.23) (2026-11-09)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.22](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.21...@agentic-kit/pi-host@0.7.22) (2026-11-09)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.21](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.20...@agentic-kit/pi-host@0.7.21) (2026-11-08)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.20](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.19...@agentic-kit/pi-host@0.7.20) (2026-11-06)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.19](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.18...@agentic-kit/pi-host@0.7.19) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.18](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.17...@agentic-kit/pi-host@0.7.18) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.17](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.16...@agentic-kit/pi-host@0.7.17) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.16](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.15...@agentic-kit/pi-host@0.7.16) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.15](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.14...@agentic-kit/pi-host@0.7.15) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.14](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.13...@agentic-kit/pi-host@0.7.14) (2026-11-05)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.13](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.12...@agentic-kit/pi-host@0.7.13) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.12](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.11...@agentic-kit/pi-host@0.7.12) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.11](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.10...@agentic-kit/pi-host@0.7.11) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.10](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.9...@agentic-kit/pi-host@0.7.10) (2026-11-04)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.9](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.8...@agentic-kit/pi-host@0.7.9) (2026-11-03)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.7...@agentic-kit/pi-host@0.7.8) (2026-11-01)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.6...@agentic-kit/pi-host@0.7.7) (2026-10-29)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.5...@agentic-kit/pi-host@0.7.6) (2026-10-29)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.4...@agentic-kit/pi-host@0.7.5) (2026-10-28)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.3...@agentic-kit/pi-host@0.7.4) (2026-10-28)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.2...@agentic-kit/pi-host@0.7.3) (2026-10-27)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.1...@agentic-kit/pi-host@0.7.2) (2026-10-26)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.7.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.7.0...@agentic-kit/pi-host@0.7.1) (2026-10-26)

**Note:** Version bump only for package @agentic-kit/pi-host

# [0.7.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.8...@agentic-kit/pi-host@0.7.0) (2026-10-24)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.7...@agentic-kit/pi-host@0.6.8) (2026-10-23)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.6...@agentic-kit/pi-host@0.6.7) (2026-10-22)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.5...@agentic-kit/pi-host@0.6.6) (2026-10-19)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.4...@agentic-kit/pi-host@0.6.5) (2026-10-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.3...@agentic-kit/pi-host@0.6.4) (2026-10-16)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.2...@agentic-kit/pi-host@0.6.3) (2026-10-16)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.1...@agentic-kit/pi-host@0.6.2) (2026-10-15)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.6.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.6.0...@agentic-kit/pi-host@0.6.1) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/pi-host

# [0.6.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.16...@agentic-kit/pi-host@0.6.0) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.16](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.15...@agentic-kit/pi-host@0.5.16) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.15](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.14...@agentic-kit/pi-host@0.5.15) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.14](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.13...@agentic-kit/pi-host@0.5.14) (2026-10-14)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.13](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.12...@agentic-kit/pi-host@0.5.13) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.12](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.11...@agentic-kit/pi-host@0.5.12) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.11](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.10...@agentic-kit/pi-host@0.5.11) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.10](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.9...@agentic-kit/pi-host@0.5.10) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.9](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.8...@agentic-kit/pi-host@0.5.9) (2026-10-13)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.8](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.7...@agentic-kit/pi-host@0.5.8) (2026-10-12)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.7](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.6...@agentic-kit/pi-host@0.5.7) (2026-10-12)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.6](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.5...@agentic-kit/pi-host@0.5.6) (2026-10-07)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.5](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.4...@agentic-kit/pi-host@0.5.5) (2026-10-02)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.4](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.3...@agentic-kit/pi-host@0.5.4) (2026-09-30)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.3](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.2...@agentic-kit/pi-host@0.5.3) (2026-09-24)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.2](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.1...@agentic-kit/pi-host@0.5.2) (2026-09-19)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.5.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.5.0...@agentic-kit/pi-host@0.5.1) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/pi-host

# [0.5.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.4.1...@agentic-kit/pi-host@0.5.0) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.4.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.4.0...@agentic-kit/pi-host@0.4.1) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/pi-host

# [0.4.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.3.0...@agentic-kit/pi-host@0.4.0) (2026-09-17)

### Bug Fixes

- **pi-host:** depend on @constructive-io/coerce via workspace:^ ([71a4b78](https://github.com/constructive-io/constructive/commit/71a4b78ce419c34427175723318081eae3ec1155))

# [0.3.0](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.2.1...@agentic-kit/pi-host@0.3.0) (2026-09-17)

**Note:** Version bump only for package @agentic-kit/pi-host

## [0.2.1](https://github.com/constructive-io/constructive/compare/@agentic-kit/pi-host@0.2.0...@agentic-kit/pi-host@0.2.1) (2026-09-15)

### Bug Fixes

- **agent-conversation:** stop sending inherited databaseId on message/task creates ([64a4198](https://github.com/constructive-io/constructive/commit/64a419831879abbf12a8f3c5c1c7f1cb4814c602))

# 0.2.0 (2026-09-15)

### Bug Fixes

- **agentic:** use workspace test tooling ([8c64fd0](https://github.com/constructive-io/constructive/commit/8c64fd0cb6b44d2eebb5431b5a0c1c5177f02c14))

### Features

- **agentic:** add agent-conversation, pi-host, run-log-client ([aad73eb](https://github.com/constructive-io/constructive/commit/aad73ebdef18da90a1a5b9b4a1b9f5619f74284b))

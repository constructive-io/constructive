// Unified external harness driver registry wiring shared PreToolUse guardrails
// into Antigravity ACP, Codex app-server, and custom ACP drivers.

import type { HarnessId } from '../contracts.js';
import type { HarnessStatus, ModelInfo } from '../contracts.js';
import {
  type AcpDriverConfig,
  type AntigravityDriverOptions,
  createAcpDriver,
  createAntigravityDriver,
} from './drivers/acp-driver.js';
import { type CodexDriverConfig, createCodexDriver } from './drivers/codex-driver.js';
import { evaluatePreToolUse } from './guard/evaluator.js';
import type { AgentDriver, DriverProbeOptions } from './types.js';

export type ExternalDriverRegistryOptions = {
  hostMachineId?: string;
  extraDenyPaths?: readonly string[];
  antigravity?: AntigravityDriverOptions;
  drivers?: readonly AgentDriver[];
  codex?: CodexDriverConfig;
  customAcp?: readonly AcpDriverConfig[];
};

export type ExternalDriverRegistry = {
  get(id: HarnessId): AgentDriver | undefined;
  list(): AgentDriver[];
  register(driver: AgentDriver): void;
  probeAll(opts?: DriverProbeOptions): Promise<HarnessStatus[]>;
  listReadyModels(opts?: DriverProbeOptions): Promise<ModelInfo[]>;
  dispose(): Promise<void>;
};

export function createExternalDriverRegistry(
  opts: ExternalDriverRegistryOptions = {},
): ExternalDriverRegistry {
  const drivers = new Map<HarnessId, AgentDriver>();

  const defaultDeny = opts.extraDenyPaths;

  const antigravity = createAntigravityDriver({
    hostMachineId: opts.hostMachineId,
    evaluateGuard: (payload) =>
      evaluatePreToolUse(
        { toolName: payload.toolName, toolInput: payload.input },
        {
          workspaceCwd: payload.cwd,
          extraDenyPaths: [...(defaultDeny ?? []), ...(payload.extraDenyPaths ?? [])],
        },
      ),
    ...opts.antigravity,
  });

  const codex = createCodexDriver({
    evaluateGuard: (payload, ctx) =>
      evaluatePreToolUse(
        { tool_name: payload.tool_name, tool_input: payload.tool_input },
        {
          workspaceCwd: ctx.workspaceCwd,
          extraDenyPaths: [...(defaultDeny ?? []), ...(ctx.extraDenyPaths ?? [])],
        },
      ),
    ...opts.codex,
  });

  drivers.set(antigravity.id, antigravity);
  drivers.set(codex.id, codex);

  for (const cfg of opts.customAcp ?? []) {
    const driver = createAcpDriver({
      hostMachineId: opts.hostMachineId,
      evaluateGuard: (payload) =>
        evaluatePreToolUse(
          { toolName: payload.toolName, toolInput: payload.input },
          {
            workspaceCwd: payload.cwd,
            extraDenyPaths: [...(defaultDeny ?? []), ...(payload.extraDenyPaths ?? [])],
          },
        ),
      ...cfg,
    });
    drivers.set(driver.id, driver);
  }

  for (const driver of opts.drivers ?? []) {
    drivers.set(driver.id, driver);
  }

  return {
    get(id) {
      return drivers.get(id);
    },
    list() {
      return [...drivers.values()];
    },
    register(driver) {
      drivers.set(driver.id, driver);
    },
    async probeAll(probeOpts) {
      const list = [...drivers.values()];
      return Promise.all(
        list.map(async (driver) => {
          try {
            return probeOpts !== undefined ? await driver.probe(probeOpts) : await driver.probe();
          } catch (err) {
            return {
              id: driver.id,
              name: driver.name,
              installed: false,
              authState: 'error' as const,
              models: [],
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }),
      );
    },
    async listReadyModels(probeOpts) {
      const statuses =
        probeOpts !== undefined ? await this.probeAll(probeOpts) : await this.probeAll();
      const models: ModelInfo[] = [];
      for (const status of statuses) {
        if (status.authState !== 'ready') continue;
        if (status.models.length > 0) {
          models.push(...status.models);
          continue;
        }
        const driver = drivers.get(status.id);
        if (driver) {
          try {
            models.push(...(await driver.listModels()));
          } catch {
            // Best-effort model listing; probe already succeeded.
          }
        }
      }
      return models;
    },
    async dispose() {
      await Promise.allSettled([...drivers.values()].map((d) => d.dispose?.()));
    },
  };
}

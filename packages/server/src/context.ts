import path from "node:path";
import {
  ensureWorkspace,
  defaultWorkspaceRoot,
  readCsv,
  syncApplications,
  workspacePaths,
  type WorkspacePaths,
} from "@aa/core";
import { loadEnv, type AppEnv } from "@aa/shared/env";
import { loadLLMConfig, type LLMConfig } from "@aa/shared/llm-config";
import type { AgentContext } from "@aa/agent";
import { EventBus } from "./events.js";
import { MCPManager } from "./mcp.js";

export interface AppContext {
  rootDir: string;
  env: AppEnv;
  llmConfig: LLMConfig;
  workspace: WorkspacePaths;
  mcp: MCPManager;
  bus: EventBus;
  agentContext(runId: string): AgentContext;
  reloadConfig(): void;
}

export function repoRoot(): string {
  if (process.env.AA_ROOT_DIR) return path.resolve(process.env.AA_ROOT_DIR);
  return path.resolve(import.meta.dirname, "..", "..", "..");
}

export function createAppContext(options: { rootDir?: string; workspaceDir?: string } = {}): AppContext {
  const rootDir = options.rootDir ?? repoRoot();
  const env = loadEnv({ cwd: rootDir, requireKey: false });
  const workspaceDir = options.workspaceDir ?? env.WORKSPACE_DIR ?? defaultWorkspaceRoot(rootDir);
  const workspace = ensureWorkspace(workspaceDir, path.join(rootDir, "config", "templates"));
  syncApplications(workspace, readCsv(workspace).rows);
  const llmConfig = loadLLMConfig({ configDir: path.join(rootDir, "config"), rootDir });
  const bus = new EventBus(workspace.runsDir);
  const mcp = new MCPManager(rootDir, workspace.browserProfileDir);

  const context: AppContext = {
    rootDir,
    env,
    llmConfig,
    workspace,
    mcp,
    bus,
    agentContext(runId) {
      return {
        workspace: context.workspace,
        llmConfig: context.llmConfig,
        env: context.env,
        toolRunner: context.mcp,
        emit: (message, data) => context.bus.emit(runId, "stage", message, data),
      };
    },
    reloadConfig() {
      context.llmConfig = loadLLMConfig({ configDir: path.join(rootDir, "config"), rootDir });
    },
  };
  return context;
}

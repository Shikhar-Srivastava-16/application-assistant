import { ChatOpenAI } from "@langchain/openai";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatOllama } from "@langchain/ollama";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { AppEnv } from "@aa/shared/env";
import { taskParams, type LLMConfig } from "@aa/shared/llm-config";

export interface AgentContext {
  workspace: import("@aa/core").WorkspacePaths;
  llmConfig: LLMConfig;
  env: AppEnv;
  toolRunner?: ToolRunner;
  emit?: (message: string, data?: unknown) => void;
}

export interface ToolRunner {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

export function createChatModel(context: AgentContext, task: string): BaseChatModel {
  const params = taskParams(context.llmConfig, task);
  const providerName = context.env.LLM_PROVIDER;
  const provider = context.llmConfig.providers[providerName];
  if (!provider) throw new Error(`Provider ${providerName} missing from config/llm.yaml`);
  const model = provider.models[task];
  if (!model) throw new Error(`No model configured for task "${task}" on ${providerName}`);

  const common = {
    model,
    temperature: params.temperature ?? 0.3,
    maxTokens: params.max_tokens ?? 4000,
    timeout: params.timeout_ms ?? 120000,
    maxRetries: params.retries ?? 2,
  };

  switch (provider.kind) {
    case "openai":
      return new ChatOpenAI({ ...common, apiKey: context.env.OPENAI_API_KEY, configuration: provider.base_url ? { baseURL: provider.base_url } : undefined });
    case "anthropic":
      return new ChatAnthropic({ ...common, apiKey: context.env.ANTHROPIC_API_KEY });
    case "ollama":
      return new ChatOllama({ model, temperature: common.temperature, baseUrl: context.env.OLLAMA_BASE_URL });
  }
}

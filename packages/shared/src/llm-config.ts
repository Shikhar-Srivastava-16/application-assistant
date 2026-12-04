import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import YAML from "yaml";

const ProviderSchema = z.object({
  kind: z.enum(["openai", "anthropic", "ollama"]),
  api_key_env: z.string().optional(),
  base_url: z.string().optional(),
  base_url_env: z.string().optional(),
  models: z.record(z.string()),
});

const ParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  timeout_ms: z.number().int().positive().optional(),
  retries: z.number().int().nonnegative().optional(),
  retry_backoff_ms: z.number().int().nonnegative().optional(),
});

export const LLMConfigSchema = z.object({
  version: z.literal(1),
  default_provider: z.string(),
  providers: z.record(ProviderSchema),
  defaults: ParamsSchema,
  tasks: z.record(ParamsSchema),
  prompts: z.record(z.string()),
  guards: z.object({
    tokens_per_application: z.number().int().positive(),
    max_iterations: z.number().int().positive(),
  }),
});

export type LLMConfig = z.infer<typeof LLMConfigSchema> & {
  configPath: string;
  promptPaths: Record<string, string>;
};

export const REQUIRED_PROMPTS = [
  "intake_extract",
  "gap_analysis",
  "cv_tailor",
  "cover_letter",
  "form_mapping",
] as const;

export interface LoadLLMConfigOptions {
  configDir: string;
  rootDir?: string;
  fileName?: string;
}

/** Load and validate config/llm.yaml — the single source of truth for LLM settings. */
export function loadLLMConfig(options: LoadLLMConfigOptions): LLMConfig {
  const configPath = path.join(options.configDir, options.fileName ?? "llm.yaml");
  if (!existsSync(configPath)) {
    throw new Error(`LLM config not found at ${configPath}`);
  }

  const raw = YAML.parse(readFileSync(configPath, "utf8"));
  const parsed = LLMConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid LLM config at ${configPath}: ${issues}`);
  }

  const config = parsed.data;
  const rootDir = options.rootDir ?? path.resolve(options.configDir, "..");
  const promptPaths: Record<string, string> = {};

  for (const key of REQUIRED_PROMPTS) {
    const ref = config.prompts[key];
    if (!ref) throw new Error(`LLM config missing prompt reference: ${key}`);
    const candidates = [
      path.isAbsolute(ref) ? ref : path.resolve(rootDir, ref),
      path.resolve(options.configDir, ref),
    ];
    const found = candidates.find((candidate) => existsSync(candidate));
    if (!found) {
      throw new Error(`Prompt file for ${key} not found (tried ${candidates.join(", ")})`);
    }
    promptPaths[key] = found;
  }

  const provider = config.providers[config.default_provider];
  if (!provider) {
    throw new Error(`default_provider "${config.default_provider}" is not defined in providers`);
  }
  for (const task of Object.keys(config.tasks)) {
    if (!Object.keys(provider.models).includes(task)) {
      throw new Error(`Provider ${config.default_provider} has no model for task "${task}"`);
    }
  }

  return { ...config, configPath, promptPaths };
}

export function taskParams(config: LLMConfig, task: string) {
  return { ...config.defaults, ...(config.tasks[task] ?? {}) };
}

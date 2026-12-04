import dotenv from "dotenv";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

export const envSchema = z.object({
  LLM_PROVIDER: z.enum(["openai", "anthropic", "ollama"]).default("openai"),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  OLLAMA_BASE_URL: z.string().default("http://127.0.0.1:11434"),
  APP_THEME: z.enum(["dark", "light", "custom"]).default("dark"),
  APP_ENV_FILE: z.string().optional(),
  WORKSPACE_DIR: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema> & { envFilePath?: string };

export interface LoadEnvOptions {
  /** Override the directory used to locate `.env`. Defaults to process.cwd(). */
  cwd?: string;
  /** Skip the "selected provider must have a key" check (useful in tests). */
  requireKey?: boolean;
}

/**
 * Resolve which .env file to load:
 * APP_ENV_FILE -> <cwd>/.env -> repo root .env.
 */
export function resolveEnvPath(cwd = process.cwd()): string | undefined {
  const explicit = process.env.APP_ENV_FILE;
  if (explicit && existsSync(explicit)) return path.resolve(explicit);
  const local = path.join(cwd, ".env");
  if (existsSync(local)) return local;
  const repo = path.resolve(cwd, "..", ".env");
  if (existsSync(repo)) return repo;
  return undefined;
}

/** Load `.env` with dotenv, validate it, and return a typed config object. */
export function loadEnv(options: LoadEnvOptions = {}): AppEnv {
  const cwd = options.cwd ?? process.cwd();
  const envFilePath = resolveEnvPath(cwd);
  if (envFilePath) dotenv.config({ path: envFilePath, override: false });

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid .env configuration: ${issues}`);
  }

  const env = { ...parsed.data, envFilePath };
  const requireKey = options.requireKey ?? true;
  if (requireKey) {
    const key =
      env.LLM_PROVIDER === "openai"
        ? env.OPENAI_API_KEY
        : env.LLM_PROVIDER === "anthropic"
          ? env.ANTHROPIC_API_KEY
          : env.OLLAMA_BASE_URL;
    if (!key) {
      throw new Error(
        `LLM_PROVIDER=${env.LLM_PROVIDER} but no key/base URL is configured in ${envFilePath ?? "the environment"}`,
      );
    }
  }
  return env;
}

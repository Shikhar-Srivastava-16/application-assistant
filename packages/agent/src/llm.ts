import { readFileSync } from "node:fs";
import { z } from "zod";
import type { AgentContext } from "./models.js";

function extractJson(text: string): string {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error(`LLM did not return JSON: ${text.slice(0, 300)}`);
  }
  return cleaned.slice(start, end + 1);
}

/** Call a model with the prompt referenced by config/llm.yaml and parse validated JSON. */
export async function structuredCall<T extends z.ZodTypeAny>(
  context: AgentContext,
  task: string,
  promptKey: string,
  variables: Record<string, unknown>,
  schema: T,
): Promise<z.infer<T>> {
  const promptPath = context.llmConfig.promptPaths[promptKey];
  if (!promptPath) throw new Error(`No prompt configured for ${promptKey}`);
  const system = readFileSync(promptPath, "utf8");
  const { createChatModel } = await import("./models.js");
  const model = createChatModel(context, task);
  context.emit?.(`llm:${task}`, { promptKey });

  const response = await model.invoke([
    { role: "system", content: system },
    { role: "user", content: JSON.stringify(variables, null, 2) },
  ]);
  const content = typeof response.content === "string" ? response.content : JSON.stringify(response.content);
  const parsed = schema.safeParse(JSON.parse(extractJson(content)));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid LLM output for ${promptKey}: ${issues}`);
  }
  return parsed.data as z.infer<T>;
}

export async function plainCall(
  context: AgentContext,
  task: string,
  promptKey: string,
  variables: Record<string, unknown>,
): Promise<string> {
  const promptPath = context.llmConfig.promptPaths[promptKey];
  if (!promptPath) throw new Error(`No prompt configured for ${promptKey}`);
  const system = readFileSync(promptPath, "utf8");
  const { createChatModel } = await import("./models.js");
  const model = createChatModel(context, task);
  const response = await model.invoke([
    { role: "system", content: system },
    { role: "user", content: JSON.stringify(variables, null, 2) },
  ]);
  return typeof response.content === "string" ? response.content : JSON.stringify(response.content);
}

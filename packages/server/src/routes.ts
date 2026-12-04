import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  addFeedback,
  appDir,
  approve,
  artifactHashes,
  compileArtifact,
  getApplicationDetail,
  listApplications,
  readCsv,
  readMeta,
  readText,
  setStatus,
  syncApplications,
  updateMeta,
  writeCsv,
  writeFormPlan,
  writeText,
} from "@aa/core";
import { runFill, runIntake, runPrepare, runRevise } from "@aa/agent";
import {
  ArtifactRequestSchema,
  FeedbackRequestSchema,
  PutCsvSchema,
  StatusRequestSchema,
  type DashboardSummary,
} from "@aa/shared";
import YAML from "yaml";
import { randomUUID } from "node:crypto";
import type { AppContext } from "./context.js";

function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  }
  return result.data;
}

function summary(applications: ReturnType<typeof listApplications>): DashboardSummary {
  const active = applications.filter((app) => app.status !== "archived");
  const byStatus: Record<string, number> = {};
  for (const app of active) byStatus[app.status] = (byStatus[app.status] ?? 0) + 1;
  const today = new Date().toISOString().slice(0, 10);
  return {
    total: active.length,
    byStatus,
    ready: active.filter((app) => ["filled", "submitted"].includes(app.status)).length,
    overdue: active.filter(
      (app) => app.deadline && app.deadline < today && !["filled", "submitted"].includes(app.status),
    ).length,
  };
}

function startRun(
  context: AppContext,
  appId: string,
  name: string,
  run: (runId: string) => Promise<unknown>,
): string {
  const runId = randomUUID();
  context.bus.create(runId);
  context.bus.emit(runId, "info", `${name} started`, { appId });
  void run(runId)
    .then((result) => {
      context.bus.emit(runId, "done", `${name} finished`, result);
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      context.bus.emit(runId, "error", message, { appId });
      try {
        updateMeta(context.workspace, appId, { lastError: message });
      } catch {
        // app may not exist yet
      }
    });
  return runId;
}

export async function registerRoutes(fastify: FastifyInstance, context: AppContext): Promise<void> {
  fastify.get("/api/health", async () => ({ ok: true, workspace: context.workspace.root }));

  fastify.get("/fixtures/:file", async (request, reply) => {
    const { file } = request.params as { file: string };
    if (!/^[a-z0-9-]+\.html$/i.test(file)) {
      reply.code(403);
      return { error: "Forbidden" };
    }
    const root = path.resolve(context.rootDir, "fixtures", "mock-ats");
    const target = path.resolve(root, file);
    if (!target.startsWith(root) || !existsSync(target)) {
      reply.code(404);
      return { error: "Not found" };
    }
    reply.type("text/html");
    return readFileSync(target, "utf8");
  });

  fastify.get("/api/config", async () => {
    const providerName = context.env.LLM_PROVIDER;
    const provider = context.llmConfig.providers[providerName];
    const key =
      providerName === "openai"
        ? context.env.OPENAI_API_KEY
        : providerName === "anthropic"
          ? context.env.ANTHROPIC_API_KEY
          : context.env.OLLAMA_BASE_URL;
    return {
      provider: providerName,
      models: provider?.models ?? {},
      theme: context.env.APP_THEME,
      envFilePath: context.env.envFilePath ?? null,
      configPath: context.llmConfig.configPath,
      keyPresent: Boolean(key),
    };
  });

  fastify.post("/api/config/reload", async () => {
    context.reloadConfig();
    return { ok: true, configPath: context.llmConfig.configPath };
  });

  fastify.get("/api/theme.css", async (_request, reply) => {
    reply.type("text/css");
    if (context.env.APP_THEME !== "custom") return "/* built-in theme */\n";
    const file = path.join(context.rootDir, "config", "theme.custom.css");
    if (!existsSync(file)) return "/* custom theme not found */\n";
    return readFileSync(file, "utf8");
  });

  fastify.get("/api/dashboard", async () => {
    const applications = listApplications(context.workspace);
    return { summary: summary(applications), applications };
  });

  fastify.get("/api/csv", async () => {
    const result = readCsv(context.workspace);
    return { raw: result.raw, rows: result.rows, warnings: result.warnings };
  });

  fastify.put("/api/csv", async (request) => {
    const { raw } = parse(PutCsvSchema, request.body);
    const parsed = writeCsv(context.workspace, raw);
    const applications = syncApplications(context.workspace, parsed.rows);
    return { rows: parsed.rows, warnings: parsed.warnings, applications };
  });

  fastify.get("/api/applications", async () => listApplications(context.workspace));

  fastify.get("/api/applications/:id", async (request) => {
    const { id } = request.params as { id: string };
    return getApplicationDetail(context.workspace, id);
  });

  fastify.patch("/api/applications/:id/status", async (request) => {
    const { id } = request.params as { id: string };
    const { status } = parse(StatusRequestSchema, request.body);
    return setStatus(context.workspace, id, status);
  });

  fastify.post("/api/applications/:id/intake", async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ url: z.string().url().optional() }).safeParse(request.body ?? {});
    const meta = readMeta(context.workspace, id);
    const url = body.success && body.data.url ? body.data.url : meta.links[0];
    if (!url) throw new Error("No URL supplied and the application has no links");
    return {
      runId: startRun(context, id, "Intake", (runId) =>
        runIntake(context.agentContext(runId), id, url),
      ),
    };
  });

  fastify.post("/api/applications/:id/prepare", async (request) => {
    const { id } = request.params as { id: string };
    return {
      runId: startRun(context, id, "Prepare", (runId) =>
        runPrepare(context.agentContext(runId), id),
      ),
    };
  });

  fastify.post("/api/applications/:id/revise", async (request) => {
    const { id } = request.params as { id: string };
    return {
      runId: startRun(context, id, "Revise", (runId) =>
        runRevise(context.agentContext(runId), id),
      ),
    };
  });

  fastify.post("/api/applications/:id/approve", async (request) => {
    const { id } = request.params as { id: string };
    return approve(context.workspace, id);
  });

  fastify.post("/api/applications/:id/feedback", async (request) => {
    const { id } = request.params as { id: string };
    const { scope, text } = parse(FeedbackRequestSchema, request.body);
    return addFeedback(context.workspace, id, scope, text);
  });

  fastify.put("/api/applications/:id/artifact", async (request) => {
    const { id } = request.params as { id: string };
    const { artifact, content } = parse(ArtifactRequestSchema, request.body);
    if (artifact === "cvTex") writeText(context.workspace, id, "cv/cv.tex", content);
    if (artifact === "letterTex") writeText(context.workspace, id, "cover-letter/cover-letter.tex", content);
    if (artifact === "formPlan") {
      const parsed = YAML.parse(content);
      writeFormPlan(context.workspace, id, parsed && typeof parsed === "object" ? parsed : {});
    }
    updateMeta(context.workspace, id, {
      status: "needs_review",
      approvedAt: null,
      approvalHashes: {},
    });
    return { ok: true, hashes: artifactHashes(context.workspace, id) };
  });

  fastify.post("/api/applications/:id/compile", async (request) => {
    const { id } = request.params as { id: string };
    const { artifact } = parse(z.object({ artifact: z.enum(["cv", "letter"]) }), request.body);
    const tex = readText(context.workspace, id, artifact === "cv" ? "cv/cv.tex" : "cover-letter/cover-letter.tex");
    return compileArtifact(context.workspace, id, artifact, tex);
  });

  fastify.post("/api/applications/:id/fill", async (request) => {
    const { id } = request.params as { id: string };
    context.mcp.openBrowser();
    return {
      runId: startRun(context, id, "Fill (submit disabled)", (runId) =>
        runFill(context.agentContext(runId), id),
      ),
    };
  });

  fastify.get("/api/applications/:id/files/*", async (request, reply) => {
    const { id } = request.params as { id: string; "*": string };
    const relative = (request.params as { "*": string })["*"];
    const file = path.resolve(appDir(context.workspace, id), relative ?? "");
    if (!file.startsWith(appDir(context.workspace, id))) {
      reply.code(403);
      return { error: "Forbidden" };
    }
    if (!existsSync(file)) {
      reply.code(404);
      return { error: "Not found" };
    }
    const ext = path.extname(file);
    reply.type(ext === ".pdf" ? "application/pdf" : "text/plain");
    return readFileSync(file);
  });

  fastify.get("/api/runs/:id/events", async (request, reply) => {
    const { id } = request.params as { id: string };
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "access-control-allow-origin": "*",
    });
    const stop = context.bus.subscribe(id, (event) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    request.raw.on("close", stop);
  });

  fastify.get("/api/mcp/status", async () => context.mcp.status());
  fastify.post("/api/browser/open", async (request) => {
    const body = z.object({ url: z.string().url().optional() }).safeParse(request.body ?? {});
    return { opened: context.mcp.openBrowser(body.success ? body.data.url : undefined) };
  });

  fastify.get("/api/latex/health", async () => {
    const { spawnSync } = await import("node:child_process");
    return {
      tectonic: spawnSync("which", ["tectonic"], { encoding: "utf8" }).status === 0,
      pdflatex: spawnSync("which", ["pdflatex"], { encoding: "utf8" }).status === 0,
    };
  });
}

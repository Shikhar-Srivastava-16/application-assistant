import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";
import {
  approvalStillValid,
  compileArtifact,
  readAnswers,
  readFormPlan,
  readMeta,
  readProfile,
  readRequirements,
  readText,
  renderCv,
  renderLetter,
  saveRequirements,
  saveVersion,
  updateMeta,
  writeFormPlan,
  writeText,
  type WorkspacePaths,
} from "@aa/core";
import { RequirementSchema, type JobRequirements } from "@aa/shared";
import { LetterSchema, TailoringSchema } from "@aa/core";
import { structuredCall } from "./llm.js";
import type { AgentContext } from "./models.js";

const GapSchema = z.object({
  matches: z.array(z.string()),
  gaps: z.array(z.string()),
  emphasis: z.array(z.string()),
  suggestedBulletIds: z.array(z.string()),
  notes: z.string(),
});

const FormMappingSchema = z.object({
  fields: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      type: z.enum(["text", "textarea", "select", "file", "checkbox"]),
      confidence: z.number(),
      source: z.string(),
    }),
  ),
  unknowns: z.array(z.string()),
});

function ctx(config: unknown): AgentContext {
  const value = (config as { configurable?: { context?: AgentContext } })?.configurable?.context;
  if (!value) throw new Error("Agent context missing from graph configuration");
  return value;
}

function emit(context: AgentContext, stage: string, data?: unknown): void {
  context.emit?.(stage, data);
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

async function fetchPosting(url: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    headers: { "user-agent": "application-assistant/0.1 (+local use)" },
  });
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
  const html = await response.text();
  return stripHtml(html);
}

function guidelinesFor(requirements: JobRequirements): string {
  const lines = [
    `# Application guidelines`,
    "",
    `**Role:** ${requirements.title}${requirements.company ? ` — ${requirements.company}` : ""}`,
    requirements.location ? `**Location:** ${requirements.location}` : "",
    requirements.deadline ? `**Deadline:** ${requirements.deadline}` : "",
    "",
    "## Requirements",
    ...requirements.requirements.map((item) => `- ${item}`),
    "",
    "## Nice to have",
    ...requirements.niceToHave.map((item) => `- ${item}`),
    "",
    "## Documents needed",
    ...requirements.documents.map((item) => `- ${item}`),
    "",
    "## Form questions",
    ...requirements.questions.map((item) => `- ${item}`),
    "",
    `**Multi-step:** ${requirements.multiStep ? "yes" : "no"}`,
    requirements.ats ? `**ATS:** ${requirements.ats}` : "",
  ];
  return lines.filter((line) => line !== "" || lines.indexOf(line) < 4).join("\n");
}

/* ------------------------------ Intake graph ------------------------------ */

const IntakeState = Annotation.Root({
  appId: Annotation<string>,
  url: Annotation<string>,
  posting: Annotation<string>,
  requirements: Annotation<JobRequirements | undefined>,
});

const intakeGraph = new StateGraph(IntakeState)
  .addNode("fetch", async (state, config) => {
    const context = ctx(config);
    emit(context, "fetching posting");
    return { posting: await fetchPosting(state.url) };
  })
  .addNode("extract", async (state, config) => {
    const context = ctx(config);
    emit(context, "extracting requirements");
    const requirements = await structuredCall(
      context,
      "extraction",
      "intake_extract",
      { text: state.posting.slice(0, 30_000) },
      RequirementSchema,
    );
    return { requirements };
  })
  .addNode("persist", async (state, config) => {
    const context = ctx(config);
    if (!state.requirements) throw new Error("Requirements extraction produced no result");
    emit(context, "saving guidelines");
    saveRequirements(
      context.workspace,
      state.appId,
      state.requirements,
      state.posting,
      guidelinesFor(state.requirements),
    );
    updateMeta(context.workspace, state.appId, { multiStep: state.requirements.multiStep });
    return {};
  })
  .addEdge(START, "fetch")
  .addEdge("fetch", "extract")
  .addEdge("extract", "persist")
  .addEdge("persist", END)
  .compile();

export async function runIntake(context: AgentContext, appId: string, url: string) {
  return intakeGraph.invoke(
    { appId, url, posting: "", requirements: undefined },
    { configurable: { context } },
  );
}

/* ------------------------------ Prepare graph ----------------------------- */

const PrepareState = Annotation.Root({
  appId: Annotation<string>,
  gap: Annotation<z.infer<typeof GapSchema> | undefined>,
  ready: Annotation<boolean>(),
});

function openFeedback(workspace: WorkspacePaths, appId: string): string {
  return readMeta(workspace, appId)
    .feedback.filter((item) => item.status === "open")
    .map((item) => `[${item.scope}] ${item.text}`)
    .join("\n");
}

const prepareGraph = new StateGraph(PrepareState)
  .addNode("analyze", async (state, config) => {
    const context = ctx(config);
    emit(context, "analysing fit");
    const requirements = readRequirements(context.workspace, state.appId);
    if (!requirements) throw new Error("Run intake before preparing an application");
    const profile = readProfile(context.workspace);
    const gap = await structuredCall(
      context,
      "research",
      "gap_analysis",
      { profile, requirements },
      GapSchema,
    );
    return { gap };
  })
  .addNode("tailor_cv", async (state, config) => {
    const context = ctx(config);
    emit(context, "tailoring CV");
    const requirements = readRequirements(context.workspace, state.appId);
    if (!requirements) throw new Error("Requirements missing");
    const profile = readProfile(context.workspace);
    const tailoring = await structuredCall(
      context,
      "writing",
      "cv_tailor",
      { profile, requirements, gap: state.gap, feedback: openFeedback(context.workspace, state.appId) },
      TailoringSchema,
    );
    const tex = renderCv(context.workspace, tailoring);
    writeText(context.workspace, state.appId, "cv/cv.tex", tex);
    const compiled = compileArtifact(context.workspace, state.appId, "cv", tex);
    if (!compiled.ok) throw new Error(`CV LaTeX failed: ${compiled.log.slice(-800)}`);
    saveVersion(context.workspace, state.appId, "cv/cv.tex", tex);
    return {};
  })
  .addNode("write_letter", async (state, config) => {
    const context = ctx(config);
    emit(context, "writing cover letter");
    const requirements = readRequirements(context.workspace, state.appId);
    if (!requirements) throw new Error("Requirements missing");
    const profile = readProfile(context.workspace);
    const letter = await structuredCall(
      context,
      "writing",
      "cover_letter",
      { profile, requirements, gap: state.gap, feedback: openFeedback(context.workspace, state.appId) },
      LetterSchema,
    );
    const tex = renderLetter(context.workspace, letter);
    writeText(context.workspace, state.appId, "cover-letter/cover-letter.tex", tex);
    const compiled = compileArtifact(context.workspace, state.appId, "letter", tex);
    if (!compiled.ok) throw new Error(`Cover letter LaTeX failed: ${compiled.log.slice(-800)}`);
    saveVersion(context.workspace, state.appId, "cover-letter/cover-letter.tex", tex);
    return {};
  })
  .addNode("assemble_packet", async (state, config) => {
    const context = ctx(config);
    emit(context, "assembling application");
    const meta = readMeta(context.workspace, state.appId);
    const packet = [
      `# ${meta.name}${meta.company ? ` — ${meta.company}` : ""}`,
      "",
      "## Requirements",
      readText(context.workspace, state.appId, "requirements.json") || "(none)",
      "",
      "## Guidelines",
      readText(context.workspace, state.appId, "guidelines.md") || "(none)",
      "",
      "## CV",
      readText(context.workspace, state.appId, "cv/cv.tex"),
      "",
      "## Cover letter",
      readText(context.workspace, state.appId, "cover-letter/cover-letter.tex"),
      "",
    ].join("\n");
    writeText(context.workspace, state.appId, "application.md", packet);
    updateMeta(context.workspace, state.appId, { status: "needs_review" });
    return { ready: true };
  })
  .addEdge(START, "analyze")
  .addEdge("analyze", "tailor_cv")
  .addEdge("tailor_cv", "write_letter")
  .addEdge("write_letter", "assemble_packet")
  .addEdge("assemble_packet", END)
  .compile();

export async function runPrepare(context: AgentContext, appId: string) {
  return prepareGraph.invoke(
    { appId, gap: undefined, ready: false },
    { configurable: { context } },
  );
}

/* ------------------------------ Revise graph ------------------------------ */

const ReviseState = Annotation.Root({
  appId: Annotation<string>,
  version: Annotation<string>,
});

const reviseGraph = new StateGraph(ReviseState)
  .addNode("regenerate", async (state, config) => {
    const context = ctx(config);
    emit(context, "applying feedback");
    const requirements = readRequirements(context.workspace, state.appId);
    if (!requirements) throw new Error("Requirements missing");
    const profile = readProfile(context.workspace);
    const feedback = openFeedback(context.workspace, state.appId);
    const tailoring = await structuredCall(
      context,
      "writing",
      "cv_tailor",
      { profile, requirements, feedback },
      TailoringSchema,
    );
    const tex = renderCv(context.workspace, tailoring);
    writeText(context.workspace, state.appId, "cv/cv.tex", tex);
    const compiled = compileArtifact(context.workspace, state.appId, "cv", tex);
    if (!compiled.ok) throw new Error(`CV LaTeX failed: ${compiled.log.slice(-800)}`);
    const version = saveVersion(context.workspace, state.appId, "cv/cv.tex", tex);
    const meta = readMeta(context.workspace, state.appId);
    const letterFeedback = meta.feedback.filter((item) => item.scope === "letter");
    if (letterFeedback.length) {
      const letter = await structuredCall(
        context,
        "writing",
        "cover_letter",
        { profile, requirements, feedback },
        LetterSchema,
      );
      const letterTex = renderLetter(context.workspace, letter);
      writeText(context.workspace, state.appId, "cover-letter/cover-letter.tex", letterTex);
      compileArtifact(context.workspace, state.appId, "letter", letterTex);
      saveVersion(context.workspace, state.appId, "cover-letter/cover-letter.tex", letterTex);
    }
    updateMeta(context.workspace, state.appId, {
      feedback: meta.feedback.map((item) => ({ ...item, status: "addressed" as const, addressedIn: version })),
      status: "needs_review",
      approvedAt: null,
      approvalHashes: {},
    });
    return { version };
  })
  .addEdge(START, "regenerate")
  .addEdge("regenerate", END)
  .compile();

export async function runRevise(context: AgentContext, appId: string) {
  return reviseGraph.invoke({ appId, version: "" }, { configurable: { context } });
}

/* ------------------------------- Fill graph ------------------------------- */

const FillState = Annotation.Root({
  appId: Annotation<string>,
  status: Annotation<string>,
  snapshot: Annotation<string>,
  fields: Annotation<Array<{ label: string; value: string; type: string }>>(),
});

const fillGraph = new StateGraph(FillState)
  .addNode("verify", async (state, config) => {
    const context = ctx(config);
    if (!approvalStillValid(context.workspace, state.appId)) {
      throw new Error("Application is not approved (or artifacts changed after approval)");
    }
    if (!context.toolRunner) throw new Error("No browser MCP tool runner configured");
    emit(context, "approval verified");
    return {};
  })
  .addNode("navigate", async (state, config) => {
    const context = ctx(config);
    const meta = readMeta(context.workspace, state.appId);
    const url = meta.links[0];
    if (!url) throw new Error("No application URL in CSV");
    emit(context, `navigating to ${url}`);
    await context.toolRunner!.callTool("browser_navigate", { url });
    updateMeta(context.workspace, state.appId, { status: "filling" });
    return {};
  })
  .addNode("inspect", async (state, config) => {
    const context = ctx(config);
    const snapshot = String(await context.toolRunner!.callTool("browser_snapshot", {}));
    emit(context, "read page snapshot");
    return { snapshot };
  })
  .addNode("map", async (state, config) => {
    const context = ctx(config);
    const mapped = await structuredCall(
      context,
      "form_mapping",
      "form_mapping",
      {
        snapshot: state.snapshot.slice(0, 20_000),
        plan: readFormPlan(context.workspace, state.appId),
        answers: readAnswers(context.workspace),
        profile: readProfile(context.workspace),
      },
      FormMappingSchema,
    );
    writeFormPlan(context.workspace, state.appId, { fields: mapped.fields, unknowns: mapped.unknowns });
    emit(context, `mapped ${mapped.fields.length} fields`, { unknowns: mapped.unknowns });
    return { fields: mapped.fields };
  })
  .addNode("fill", async (state, config) => {
    const context = ctx(config);
    for (const field of state.fields) {
      if (!field.value) continue;
      await context.toolRunner!.callTool("browser_type", {
        element: field.label,
        text: field.value,
      });
    }
    emit(context, "form filled — stopping before submit");
    await context.toolRunner!.callTool("browser_take_screenshot", {});
    return {};
  })
  .addNode("finish", async (state, config) => {
    const context = ctx(config);
    const meta = readMeta(context.workspace, state.appId);
    const status = meta.multiStep ? "multi_step" : "filled";
    updateMeta(context.workspace, state.appId, { status, currentStep: meta.multiStep ? 1 : 0 });
    return { status };
  })
  .addEdge(START, "verify")
  .addEdge("verify", "navigate")
  .addEdge("navigate", "inspect")
  .addEdge("inspect", "map")
  .addEdge("map", "fill")
  .addEdge("fill", "finish")
  .addEdge("finish", END)
  .compile();

export async function runFill(context: AgentContext, appId: string) {
  return fillGraph.invoke(
    { appId, status: "", snapshot: "", fields: [] },
    { configurable: { context } },
  );
}

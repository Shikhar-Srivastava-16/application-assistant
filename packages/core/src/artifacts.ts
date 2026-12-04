import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import {
  ApplicationDetailSchema,
  FeedbackSchema,
  MetaSchema,
  RequirementSchema,
  type ApplicationDetail,
  type ApplicationMeta,
  type CsvRow,
  type FeedbackItem,
  type JobRequirements,
  type Status,
} from "@aa/shared";
import { readIfExists, workspacePaths, type WorkspacePaths } from "./workspace.js";
import { hash, now, safeFilename, slugify } from "./util.js";

export function appDir(workspace: WorkspacePaths, id: string): string {
  if (!/^[a-zA-Z0-9._-]+$/.test(id) || id.includes("..")) {
    throw new Error(`Invalid application id: ${id}`);
  }
  return path.join(workspace.applicationsDir, id);
}

function appFile(workspace: WorkspacePaths, id: string, relative: string): string {
  return path.join(appDir(workspace, id), relative);
}

export function readMeta(workspace: WorkspacePaths, id: string): ApplicationMeta {
  const file = appFile(workspace, id, "meta.yaml");
  if (!existsSync(file)) throw new Error(`Application ${id} does not exist`);
  return MetaSchema.parse(YAML.parse(readFileSync(file, "utf8")));
}

export function writeMeta(workspace: WorkspacePaths, meta: ApplicationMeta): void {
  mkdirSync(appDir(workspace, meta.id), { recursive: true });
  writeFileSync(
    appFile(workspace, meta.id, "meta.yaml"),
    YAML.stringify(MetaSchema.parse(meta)),
    "utf8",
  );
}

export function updateMeta(
  workspace: WorkspacePaths,
  id: string,
  patch: Partial<ApplicationMeta>,
): ApplicationMeta {
  const meta = { ...readMeta(workspace, id), ...patch, id, updatedAt: now() };
  writeMeta(workspace, meta);
  syncMultiStepQueue(workspace);
  return meta;
}

/** Keep the separate multi-step queue index in sync with application metadata. */
export function syncMultiStepQueue(workspace: WorkspacePaths): ApplicationMeta[] {
  const apps = listApplications(workspace).filter(
    (app) => app.status === "multi_step" || (app.multiStep && !["submitted", "archived"].includes(app.status)),
  );
  writeFileSync(
    workspace.multiStepFile,
    YAML.stringify(
      apps.map((app) => ({
        id: app.id,
        name: app.name,
        currentStep: app.currentStep,
        url: app.links[0] ?? null,
      })),
    ),
    "utf8",
  );
  return apps;
}

export function listApplications(workspace: WorkspacePaths): ApplicationMeta[] {
  if (!existsSync(workspace.applicationsDir)) return [];
  return readdirSync(workspace.applicationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(entry.parentPath ?? workspace.applicationsDir, entry.name, "meta.yaml")))
    .map((entry) => {
      try {
        return readMeta(workspace, entry.name);
      } catch {
        return null;
      }
    })
    .filter((meta): meta is ApplicationMeta => meta !== null)
    .sort((a, b) => {
      if (a.deadline && b.deadline && a.deadline !== b.deadline) return a.deadline.localeCompare(b.deadline);
      if (a.deadline && !b.deadline) return -1;
      if (!a.deadline && b.deadline) return 1;
      return a.name.localeCompare(b.name);
    });
}

export function createApplication(workspace: WorkspacePaths, row: CsvRow): ApplicationMeta {
  const dir = appDir(workspace, row.id);
  if (existsSync(path.join(dir, "meta.yaml"))) return readMeta(workspace, row.id);
  mkdirSync(path.join(dir, "form"), { recursive: true });
  mkdirSync(path.join(dir, "cv"), { recursive: true });
  mkdirSync(path.join(dir, "cover-letter"), { recursive: true });
  mkdirSync(path.join(dir, "feedback"), { recursive: true });
  mkdirSync(path.join(dir, "versions"), { recursive: true });
  mkdirSync(path.join(dir, "evidence"), { recursive: true });

  const timestamp = now();
  const meta = MetaSchema.parse({
    id: row.id,
    name: row.name,
    company: row.company,
    links: row.links
      .split(";")
      .map((link) => link.trim())
      .filter(Boolean),
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(row.deadline) ? row.deadline : null,
    status: "new",
    multiStep: false,
    currentStep: 0,
    approvedAt: null,
    approvalHashes: {},
    feedback: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    lastError: null,
  });
  writeMeta(workspace, meta);
  writeText(workspace, row.id, "posting.md", "");
  writeText(workspace, row.id, "guidelines.md", "");
  writeText(workspace, row.id, "application.md", `# ${row.name}\n\nPrepared application packet.\n`);
  writeText(workspace, row.id, "cv/cv.tex", "% CV not generated yet\n\\documentclass{article}\n\\begin{document}\nCV pending\n\\end{document}\n");
  writeText(workspace, row.id, "cover-letter/cover-letter.tex", "% Cover letter not generated yet\n\\documentclass{article}\n\\begin{document}\nCover letter pending\n\\end{document}\n");
  writeText(workspace, row.id, "form/plan.yaml", "{}\n");
  return meta;
}

/** Reconcile CSV rows with application folders. Missing rows are archived, not deleted. */
export function syncApplications(workspace: WorkspacePaths, rows: CsvRow[]): ApplicationMeta[] {
  const ids = new Set(rows.map((row) => row.id));
  const metas = listApplications(workspace);
  for (const meta of metas) {
    if (!ids.has(meta.id) && meta.status !== "archived") {
      updateMeta(workspace, meta.id, { status: "archived" });
    }
  }
  const result: ApplicationMeta[] = [];
  for (const row of rows) {
    const meta = createApplication(workspace, row);
    const patch: Partial<ApplicationMeta> = {
      name: row.name,
      company: row.company,
      links: row.links.split(";").map((link) => link.trim()).filter(Boolean),
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(row.deadline) ? row.deadline : null,
    };
    if (meta.status === "archived") patch.status = "new";
    result.push(updateMeta(workspace, row.id, patch));
  }
  return result;
}

export function writeText(workspace: WorkspacePaths, id: string, relative: string, content: string): void {
  const file = appFile(workspace, id, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

export function readText(workspace: WorkspacePaths, id: string, relative: string): string {
  return readIfExists(appFile(workspace, id, relative));
}

export function saveRequirements(
  workspace: WorkspacePaths,
  id: string,
  requirements: JobRequirements,
  posting: string,
  guidelines: string,
): void {
  writeText(workspace, id, "requirements.json", JSON.stringify(RequirementSchema.parse(requirements), null, 2));
  writeText(workspace, id, "posting.md", posting);
  writeText(workspace, id, "guidelines.md", guidelines);
  updateMeta(workspace, id, { requirements, status: "researching" });
}

export function readRequirements(workspace: WorkspacePaths, id: string): JobRequirements | undefined {
  const raw = readText(workspace, id, "requirements.json");
  if (!raw) return undefined;
  try {
    return RequirementSchema.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

export function readFormPlan(workspace: WorkspacePaths, id: string): Record<string, unknown> {
  const raw = readText(workspace, id, "form/plan.yaml");
  if (!raw.trim()) return {};
  const parsed = YAML.parse(raw);
  return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
}

export function writeFormPlan(workspace: WorkspacePaths, id: string, plan: Record<string, unknown>): void {
  writeText(workspace, id, "form/plan.yaml", YAML.stringify(plan));
}

export function addFeedback(
  workspace: WorkspacePaths,
  id: string,
  scope: FeedbackItem["scope"],
  text: string,
): FeedbackItem {
  const item = FeedbackSchema.parse({
    id: `fb-${Date.now()}`,
    scope,
    text,
    status: "open",
    createdAt: now(),
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeText(workspace, id, `feedback/${stamp}-${scope}.yaml`, YAML.stringify(item));
  const meta = readMeta(workspace, id);
  updateMeta(workspace, id, {
    feedback: [...meta.feedback, item],
    status: "changes_requested",
  });
  return item;
}

export function artifactHashes(workspace: WorkspacePaths, id: string): Record<string, string> {
  return {
    cvTex: hash(readText(workspace, id, "cv/cv.tex")),
    letterTex: hash(readText(workspace, id, "cover-letter/cover-letter.tex")),
    formPlan: hash(readText(workspace, id, "form/plan.yaml")),
  };
}

export function approve(workspace: WorkspacePaths, id: string): ApplicationMeta {
  const approvalHashes = artifactHashes(workspace, id);
  return updateMeta(workspace, id, {
    status: "approved",
    approvedAt: now(),
    approvalHashes,
    lastError: null,
  });
}

/** Returns false and invalidates approval when approved artifacts changed. */
export function approvalStillValid(workspace: WorkspacePaths, id: string): boolean {
  const meta = readMeta(workspace, id);
  if (meta.status !== "approved") return false;
  const current = artifactHashes(workspace, id);
  const valid = Object.entries(meta.approvalHashes).every(([key, value]) => current[key] === value);
  if (!valid) {
    updateMeta(workspace, id, { status: "needs_review", approvedAt: null, approvalHashes: {} });
  }
  return valid;
}

export function saveVersion(workspace: WorkspacePaths, id: string, relative: string, content: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = `${stamp}-${safeFilename(path.basename(relative))}`;
  writeText(workspace, id, `versions/${name}`, content);
  return name;
}

export function markFeedbackAddressed(workspace: WorkspacePaths, id: string, version: string): void {
  const meta = readMeta(workspace, id);
  const feedback = meta.feedback.map((item) => ({
    ...item,
    status: "addressed" as const,
    addressedIn: version,
  }));
  updateMeta(workspace, id, { feedback, status: "needs_review" });
}

export function setStatus(workspace: WorkspacePaths, id: string, status: Status): ApplicationMeta {
  return updateMeta(workspace, id, { status });
}

export function getApplicationDetail(workspace: WorkspacePaths, id: string): ApplicationDetail {
  const meta = readMeta(workspace, id);
  const feedbackDir = appFile(workspace, id, "feedback");
  const feedback = existsSync(feedbackDir)
    ? readdirSync(feedbackDir)
        .filter((file) => file.endsWith(".yaml"))
        .map((file) => ({ file, text: readText(workspace, id, `feedback/${file}`) }))
    : [];

  return ApplicationDetailSchema.parse({
    meta,
    posting: readText(workspace, id, "posting.md"),
    guidelines: readText(workspace, id, "guidelines.md"),
    application: readText(workspace, id, "application.md"),
    cvTex: readText(workspace, id, "cv/cv.tex"),
    letterTex: readText(workspace, id, "cover-letter/cover-letter.tex"),
    cvPdf: existsSync(appFile(workspace, id, "cv/cv.pdf"))
      ? `/api/applications/${id}/files/cv/cv.pdf`
      : null,
    letterPdf: existsSync(appFile(workspace, id, "cover-letter/cover-letter.pdf"))
      ? `/api/applications/${id}/files/cover-letter/cover-letter.pdf`
      : null,
    formPlan: readFormPlan(workspace, id),
    feedback,
  });
}

export function deleteApplication(workspace: WorkspacePaths, id: string): void {
  rmSync(appDir(workspace, id), { recursive: true, force: true });
}

export function ensureSlug(name: string, company = ""): string {
  return slugify(`${company}-${name}`);
}

export function defaultWorkspace(): WorkspacePaths {
  return workspacePaths(process.env.WORKSPACE_DIR ?? path.join(process.cwd(), "data"));
}

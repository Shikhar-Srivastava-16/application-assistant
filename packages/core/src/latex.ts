import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { z } from "zod";
import { readIfExists, type WorkspacePaths } from "./workspace.js";
import { readProfile, type Profile, type ProfileSection } from "./profile.js";

export const TailoringSchema = z.object({
  selectedBulletIds: z.array(z.string()).default([]),
  order: z.array(z.string()).default([]),
  rewrites: z.array(z.object({ id: z.string(), text: z.string() })).default([]),
  skills: z.array(z.string()).default([]),
  headline: z.string().default(""),
  summary: z.string().default(""),
  rationale: z.string().default(""),
});
export type Tailoring = z.infer<typeof TailoringSchema>;

export const LetterSchema = z.object({
  recipient: z.string().default("Hiring Team"),
  paragraphs: z.array(z.string()).min(1),
  closing: z.string().default(""),
  keywords: z.array(z.string()).default([]),
});
export type LetterContent = z.infer<typeof LetterSchema>;

export function escapeLatex(value: string): string {
  return value
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([{}])/g, "\\$1")
    .replace(/([#$&%_])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

const RAW_KEYS = new Set(["experience", "projects", "education", "skills", "body"]);

/** Minimal Jinja-like renderer: `{{ key }}` and `{% if key %}...{% endif %}`. */
export function renderTemplate(template: string, values: Record<string, string>): string {
  let output = template.replace(
    /\{%\s*if\s+(\w+)\s*%\}([\s\S]*?)\{%\s*endif\s*%\}/g,
    (_match, key: string, body: string) => (values[key] ? body : ""),
  );
  output = output.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => {
    const value = values[key] ?? "";
    return RAW_KEYS.has(key) ? value : escapeLatex(value);
  });
  return output;
}

function sectionBlock(profile: Profile, tailoring: Tailoring, type: ProfileSection["type"]): string {
  const rewrites = new Map(tailoring.rewrites.map((item) => [item.id, item.text]));
  const selected = tailoring.selectedBulletIds.length
    ? profile.sections.filter((section) => tailoring.selectedBulletIds.includes(section.id))
    : profile.sections;
  const order = new Map(tailoring.order.map((id, index) => [id, index]));
  const sections = selected
    .filter((section) => section.type === type)
    .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));

  if (!sections.length) return "\\textit{None listed}\\par";
  return sections
    .map((section) => {
      const title = escapeLatex(section.title);
      const dates = section.dates ? `\\hfill ${escapeLatex(section.dates)}` : "";
      const text = escapeLatex(rewrites.get(section.id) ?? section.text);
      return `\\noindent\\textbf{${title}}${dates}\\\\\n${text}\\par\\vspace{2mm}\n`;
    })
    .join("\n");
}

export function renderCv(workspace: WorkspacePaths, tailoring: Tailoring): string {
  const profile = readProfile(workspace);
  const templatePath = path.join(workspace.profileDir, "cv-base.tex.jinja");
  const template = readFileSync(templatePath, "utf8");
  const skills = tailoring.skills.length ? tailoring.skills : profile.skills;
  return renderTemplate(template, {
    name: profile.contact.name,
    headline: tailoring.headline || profile.headline,
    email: profile.contact.email,
    phone: profile.contact.phone,
    location: profile.contact.location,
    linkedin: profile.contact.linkedin,
    github: profile.contact.github,
    summary: tailoring.summary || profile.summary,
    experience: sectionBlock(profile, tailoring, "experience"),
    projects: sectionBlock(profile, tailoring, "project"),
    education: sectionBlock(profile, tailoring, "education"),
    skills: skills.map(escapeLatex).join(", "),
  });
}

export function renderLetter(workspace: WorkspacePaths, letter: LetterContent): string {
  const profile = readProfile(workspace);
  const templatePath = path.join(workspace.profileDir, "letter.tex.jinja");
  const template = readFileSync(templatePath, "utf8");
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const body = [
    ...letter.paragraphs.map((paragraph) => escapeLatex(paragraph)),
    letter.closing ? escapeLatex(letter.closing) : "",
  ]
    .filter(Boolean)
    .join("\\par\\vspace{3mm}\n");
  return renderTemplate(template, {
    name: profile.contact.name,
    email: profile.contact.email,
    phone: profile.contact.phone,
    date,
    recipient: letter.recipient,
    hiring_manager: "Hiring Team",
    body,
  });
}

export interface CompileResult {
  ok: boolean;
  log: string;
  pdfPath?: string;
}

/** Compile TeX in a temp dir. Prefers Tectonic, falls back to pdflatex. */
export function compileLatex(tex: string, targetPdf: string): CompileResult {
  const temp = mkdtempSync(path.join(tmpdir(), "aa-latex-"));
  try {
    writeFileSync(path.join(temp, "main.tex"), tex, "utf8");
    const tectonic = spawnSync("which", ["tectonic"], { encoding: "utf8" });
    const useTectonic = tectonic.status === 0;
    const command = useTectonic ? "tectonic" : "pdflatex";
    const args = useTectonic
      ? ["-X", "compile", "main.tex", "--outdir", temp]
      : ["-interaction=nonstopmode", "-halt-on-error", "-output-directory", temp, "main.tex"];
    const result = spawnSync(command, args, {
      cwd: temp,
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, TECTONIC_CACHE_DIR: path.join(temp, "cache") },
    });
    const log = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
    const pdf = path.join(temp, "main.pdf");
    if (result.error) return { ok: false, log: `${log}\n${result.error.message}` };
    if (!existsSync(pdf)) return { ok: false, log: log || "LaTeX produced no PDF" };
    copyFileSync(pdf, targetPdf);
    return { ok: true, log };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function compileArtifact(workspace: WorkspacePaths, id: string, artifact: "cv" | "letter", tex: string): CompileResult {
  const target = path.join(
    workspace.applicationsDir,
    id,
    artifact === "cv" ? "cv/cv.pdf" : "cover-letter/cover-letter.pdf",
  );
  const logFile = path.join(
    workspace.applicationsDir,
    id,
    artifact === "cv" ? "cv/build.log" : "cover-letter/build.log",
  );
  const result = compileLatex(tex, target);
  writeFileSync(logFile, result.log, "utf8");
  return result;
}

export function readTemplate(workspace: WorkspacePaths, name: string): string {
  return readIfExists(path.join(workspace.profileDir, name));
}

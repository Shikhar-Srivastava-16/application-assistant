import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface WorkspacePaths {
  root: string;
  configDir: string;
  templatesDir: string;
  profileDir: string;
  applicationsDir: string;
  multiStepFile: string;
  positionsCsv: string;
  runsDir: string;
  browserProfileDir: string;
  backupsDir: string;
}

export function workspacePaths(root: string): WorkspacePaths {
  return {
    root,
    configDir: path.join(root, "config"),
    templatesDir: path.join(root, "config", "templates"),
    profileDir: path.join(root, "profile"),
    applicationsDir: path.join(root, "applications"),
    multiStepFile: path.join(root, "multi-step", "queue.json"),
    positionsCsv: path.join(root, "positions.csv"),
    runsDir: path.join(root, "runs"),
    browserProfileDir: path.join(root, "browser-profile"),
    backupsDir: path.join(root, "BACKUPS"),
  };
}

/** Default workspace: WORKSPACE_DIR from .env, otherwise <repo>/data. */
export function defaultWorkspaceRoot(repoRoot: string): string {
  return process.env.WORKSPACE_DIR
    ? path.resolve(process.env.WORKSPACE_DIR)
    : path.join(repoRoot, "data");
}

/** Create the workspace and seed templates when missing. Never overwrites existing files. */
export function ensureWorkspace(root: string, templatesRoot?: string): WorkspacePaths {
  const paths = workspacePaths(root);
  const templatesDir = templatesRoot ?? paths.templatesDir;
  const dirs = [
    root,
    paths.profileDir,
    paths.applicationsDir,
    path.dirname(paths.multiStepFile),
    paths.runsDir,
    paths.browserProfileDir,
    paths.backupsDir,
  ];
  for (const dir of dirs) mkdirSync(dir, { recursive: true });

  if (!existsSync(paths.positionsCsv)) {
    copyFileSync(path.join(templatesDir, "positions.csv"), paths.positionsCsv);
  }
  for (const name of ["profile.yaml", "answers.yaml", "cv-base.tex.jinja", "letter.tex.jinja"]) {
    const target = path.join(paths.profileDir, name);
    if (!existsSync(target)) copyFileSync(path.join(templatesDir, name), target);
  }
  if (!existsSync(paths.multiStepFile)) {
    writeFileSync(paths.multiStepFile, "[]\n", "utf8");
  }
  return paths;
}

export function readIfExists(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

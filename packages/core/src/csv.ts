import { copyFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import { CsvRowSchema, type CsvRow } from "@aa/shared";
import { readIfExists, workspacePaths, type WorkspacePaths } from "./workspace.js";
import { slugify } from "./util.js";

export const CSV_COLUMNS = [
  "id",
  "name",
  "company",
  "links",
  "deadline",
  "requirements",
  "location",
  "notes",
] as const;

export interface ParsedCsv {
  rows: CsvRow[];
  warnings: string[];
}

function validDate(value: string): boolean {
  if (!value) return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value).getTime());
}

function validLinks(value: string): boolean {
  if (!value) return true;
  return value
    .split(";")
    .map((link) => link.trim())
    .filter(Boolean)
    .every((link) => {
      try {
        new URL(link);
        return true;
      } catch {
        return false;
      }
    });
}

export function parseCsv(raw: string): ParsedCsv {
  const warnings: string[] = [];
  const parsed = Papa.parse<Record<string, string>>(raw, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim().toLowerCase(),
  });
  if (parsed.errors.length) {
    throw new Error(
      parsed.errors.map((error) => `row ${(error.row ?? 0) + 2}: ${error.message}`).join("; "),
    );
  }

  const used = new Set<string>();
  const rows: CsvRow[] = parsed.data.map((record, index) => {
    const name = (record.name ?? "").trim();
    if (!name) throw new Error(`row ${index + 2}: name is required`);

    let id = (record.id ?? "").trim() || slugify(`${record.company ?? ""}-${name}`);
    if (used.has(id)) {
      const base = id;
      let suffix = 2;
      while (used.has(`${base}-${suffix}`)) suffix += 1;
      id = `${base}-${suffix}`;
      warnings.push(`row ${index + 2}: duplicate id changed to ${id}`);
    }
    used.add(id);

    const row = CsvRowSchema.parse({
      id,
      name,
      company: record.company ?? "",
      links: record.links ?? "",
      deadline: (record.deadline ?? "").trim(),
      requirements: record.requirements ?? "",
      location: record.location ?? "",
      notes: record.notes ?? "",
    });

    if (!validDate(row.deadline)) warnings.push(`row ${index + 2}: invalid deadline "${row.deadline}"`);
    if (!validLinks(row.links)) warnings.push(`row ${index + 2}: invalid URL in links`);
    return row;
  });

  return { rows, warnings };
}

export function serializeCsv(rows: CsvRow[]): string {
  return Papa.unparse({
    fields: [...CSV_COLUMNS],
    data: rows.map((row) => CSV_COLUMNS.map((column) => row[column] ?? "")),
  });
}

export function readCsv(workspace: WorkspacePaths): { raw: string; rows: CsvRow[]; warnings: string[] } {
  const raw = readIfExists(workspace.positionsCsv);
  const parsed = parseCsv(raw);
  return { raw, rows: parsed.rows, warnings: parsed.warnings };
}

export function writeCsv(workspace: WorkspacePaths | string, raw: string): ParsedCsv {
  const paths = typeof workspace === "string" ? workspacePaths(workspace) : workspace;
  const parsed = parseCsv(raw);
  const canonical = serializeCsv(parsed.rows);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  copyFileSync(paths.positionsCsv, path.join(paths.backupsDir, `${stamp}-positions.csv`));
  const tmp = `${paths.positionsCsv}.tmp`;
  writeFileSync(tmp, canonical, "utf8");
  renameSync(tmp, paths.positionsCsv);
  return parsed;
}

import { createHash } from "node:crypto";

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "application";
}

export function hash(content: string): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

export function now(): string {
  return new Date().toISOString();
}

export function safeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-");
}

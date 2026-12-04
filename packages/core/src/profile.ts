import { z } from "zod";
import YAML from "yaml";
import { readIfExists, type WorkspacePaths } from "./workspace.js";

export const ContactSchema = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string().default(""),
  location: z.string().default(""),
  linkedin: z.string().default(""),
  github: z.string().default(""),
});

export const ProfileSectionSchema = z.object({
  id: z.string(),
  type: z.enum(["experience", "project", "education", "other"]),
  title: z.string(),
  dates: z.string().default(""),
  text: z.string(),
});

export const ProfileSchema = z.object({
  contact: ContactSchema,
  headline: z.string().default(""),
  summary: z.string().default(""),
  sections: z.array(ProfileSectionSchema).default([]),
  skills: z.array(z.string()).default([]),
});

export type Profile = z.infer<typeof ProfileSchema>;
export type ProfileSection = z.infer<typeof ProfileSectionSchema>;

export function readProfile(workspace: WorkspacePaths): Profile {
  const raw = readIfExists(`${workspace.profileDir}/profile.yaml`);
  if (!raw) throw new Error("profile.yaml is missing — seed the workspace first");
  return ProfileSchema.parse(YAML.parse(raw));
}

export function readAnswers(workspace: WorkspacePaths): Record<string, string> {
  const raw = readIfExists(`${workspace.profileDir}/answers.yaml`);
  if (!raw) return {};
  const parsed = YAML.parse(raw);
  return parsed && typeof parsed === "object"
    ? Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value ?? "")]))
    : {};
}

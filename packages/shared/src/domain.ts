import { z } from "zod";

export const STATUSES = [
  "new",
  "researching",
  "drafting",
  "needs_review",
  "changes_requested",
  "approved",
  "filling",
  "filled",
  "multi_step",
  "submitted",
  "archived",
] as const;

export const StatusSchema = z.enum(STATUSES);
export type Status = z.infer<typeof StatusSchema>;

export const CsvRowSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  company: z.string().default(""),
  links: z.string().default(""),
  deadline: z.string().default(""),
  requirements: z.string().default(""),
  location: z.string().default(""),
  notes: z.string().default(""),
});
export type CsvRow = z.infer<typeof CsvRowSchema>;

export const RequirementSchema = z.object({
  title: z.string(),
  company: z.string(),
  location: z.string(),
  deadline: z.string().nullable(),
  requirements: z.array(z.string()),
  niceToHave: z.array(z.string()),
  keywords: z.array(z.string()),
  documents: z.array(z.string()),
  questions: z.array(z.string()),
  multiStep: z.boolean(),
  ats: z.string().nullable(),
  summary: z.string(),
});
export type JobRequirements = z.infer<typeof RequirementSchema>;

export const FeedbackSchema = z.object({
  id: z.string(),
  scope: z.enum(["cv", "letter", "plan", "general"]),
  text: z.string(),
  status: z.enum(["open", "addressed"]),
  addressedIn: z.string().optional(),
  createdAt: z.string(),
});
export type FeedbackItem = z.infer<typeof FeedbackSchema>;

export const MetaSchema = z.object({
  id: z.string(),
  name: z.string(),
  company: z.string(),
  links: z.array(z.string()),
  deadline: z.string().nullable(),
  status: StatusSchema,
  multiStep: z.boolean(),
  currentStep: z.number().int().nonnegative().default(0),
  approvedAt: z.string().nullable(),
  approvalHashes: z.record(z.string()).default({}),
  feedback: z.array(FeedbackSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
  requirements: RequirementSchema.optional(),
  lastError: z.string().nullable().default(null),
});
export type ApplicationMeta = z.infer<typeof MetaSchema>;

export const DashboardSummarySchema = z.object({
  total: z.number(),
  byStatus: z.record(z.number()),
  ready: z.number(),
  overdue: z.number(),
});
export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;

export const RUN_EVENT_TYPES = [
  "info",
  "stage",
  "llm",
  "tool",
  "error",
  "done",
] as const;
export const RunEventSchema = z.object({
  type: z.enum(RUN_EVENT_TYPES),
  message: z.string(),
  timestamp: z.string(),
  data: z.unknown().optional(),
});
export type RunEvent = z.infer<typeof RunEventSchema>;

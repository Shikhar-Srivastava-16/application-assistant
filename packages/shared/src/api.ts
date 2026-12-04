import { z } from "zod";
import { CsvRowSchema, DashboardSummarySchema, MetaSchema } from "./domain.js";

export const PublicConfigSchema = z.object({
  provider: z.string(),
  models: z.record(z.string()),
  theme: z.enum(["dark", "light", "custom"]),
  envFilePath: z.string().nullable(),
  configPath: z.string(),
  keyPresent: z.boolean(),
});
export type PublicConfig = z.infer<typeof PublicConfigSchema>;

export const ApplicationListSchema = z.array(MetaSchema);
export type ApplicationList = z.infer<typeof ApplicationListSchema>;

export const ApplicationDetailSchema = z.object({
  meta: MetaSchema,
  posting: z.string(),
  guidelines: z.string(),
  application: z.string(),
  cvTex: z.string(),
  letterTex: z.string(),
  cvPdf: z.string().nullable(),
  letterPdf: z.string().nullable(),
  formPlan: z.record(z.unknown()),
  feedback: z.array(z.object({ file: z.string(), text: z.string() })),
});
export type ApplicationDetail = z.infer<typeof ApplicationDetailSchema>;

export const DashboardPayloadSchema = z.object({
  summary: DashboardSummarySchema,
  applications: ApplicationListSchema,
});
export type DashboardPayload = z.infer<typeof DashboardPayloadSchema>;

export const CsvResponseSchema = z.object({
  raw: z.string(),
  rows: z.array(CsvRowSchema),
  warnings: z.array(z.string()).default([]),
});
export type CsvResponse = z.infer<typeof CsvResponseSchema>;

export const PutCsvSchema = z.object({ raw: z.string() });
export const FeedbackRequestSchema = z.object({
  scope: z.enum(["cv", "letter", "plan", "general"]),
  text: z.string().min(1),
});
export const StatusRequestSchema = z.object({
  status: MetaSchema.shape.status,
});
export const ArtifactRequestSchema = z.object({
  artifact: z.enum(["cvTex", "letterTex", "formPlan"]),
  content: z.string(),
});

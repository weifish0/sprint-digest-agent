import { z } from "zod";

/** Normalized task, independent of the source tool (Jira, Notion, fixture). */
export const TaskStatus = z.enum(["todo", "in_progress", "in_review", "blocked", "done"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

export const Task = z.object({
  key: z.string().regex(/^[A-Z][A-Z0-9]+-\d+$/, "expected an issue key such as WEB-101"),
  title: z.string().min(1),
  status: TaskStatus,
  type: z.enum(["feature", "bug", "design", "chore"]).default("feature"),
  assignee: z.string().min(1).nullable(),
  storyPoints: z.number().nonnegative().nullable(),
  dueDate: isoDate.nullable(),
  updatedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "expected an ISO timestamp"),
  blockedReason: z.string().min(1).nullable().default(null),
  labels: z.array(z.string()).default([]),
  url: z.string().url().optional(),
});
export type Task = z.infer<typeof Task>;

export const SprintContext = z.object({
  sprintName: z.string().min(1),
  team: z.string().min(1),
  startDate: isoDate,
  endDate: isoDate,
  /** "Today" is injected so a run is reproducible and testable. */
  today: isoDate,
});
export type SprintContext = z.infer<typeof SprintContext>;

/** A record the source returned that could not be normalized. It is reported, never silently dropped. */
export interface DataIssue {
  ref: string;
  problem: string;
}

export interface SourceResult {
  tasks: Task[];
  dataIssues: DataIssue[];
}

/**
 * What the LLM is allowed to write. Every number shown to readers comes from
 * code (metrics.ts); the model only writes narrative and cites ticket keys.
 */
export const DigestNarrative = z.object({
  headline: z.string().min(4).max(60),
  summary: z.string().min(10).max(300),
  risks: z
    .array(
      z.object({
        ticketKeys: z.array(z.string()).min(1),
        severity: z.enum(["high", "medium", "low"]),
        reason: z.string().min(4).max(160),
        suggestedAction: z.string().min(4).max(160),
        owner: z.string().nullable(),
      }),
    )
    .max(10),
  highlights: z
    .array(z.object({ ticketKeys: z.array(z.string()).min(1), text: z.string().min(4).max(120) }))
    .max(5),
  questionsForPM: z.array(z.string().min(4).max(120)).max(3),
});
export type DigestNarrative = z.infer<typeof DigestNarrative>;

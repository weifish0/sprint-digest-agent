import type { SprintContext, Task, TaskStatus } from "./schema.js";

export interface SprintMetrics {
  total: number;
  byStatus: Record<TaskStatus, number>;
  pointsTotal: number;
  pointsDone: number;
  /** 0-100, points-based when every task has points, otherwise count-based. */
  completionPct: number;
  completionBasis: "points" | "count";
  /** 0-100, share of the sprint's calendar days already elapsed. */
  elapsedPct: number;
  daysLeft: number;
  onTrack: boolean;
  overdue: string[];
  blocked: string[];
  blockedWithoutReason: string[];
  stale: string[];
  unassigned: string[];
  /** Keys that must be addressed by at least one risk item in the digest. */
  mustCover: string[];
}

const DAY = 24 * 60 * 60 * 1000;
/** Behind by more than this many percentage points means "not on track". */
export const ON_TRACK_TOLERANCE = 15;

const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

export function computeMetrics(tasks: Task[], ctx: SprintContext, staleDays = 3): SprintMetrics {
  const byStatus: Record<TaskStatus, number> = { todo: 0, in_progress: 0, in_review: 0, blocked: 0, done: 0 };
  for (const t of tasks) byStatus[t.status] += 1;

  const open = tasks.filter((t) => t.status !== "done");
  const today = day(ctx.today);

  const allPointed = tasks.length > 0 && tasks.every((t) => t.storyPoints !== null);
  const pointsTotal = sum(tasks.map((t) => t.storyPoints ?? 0));
  const pointsDone = sum(tasks.filter((t) => t.status === "done").map((t) => t.storyPoints ?? 0));
  const completionPct =
    tasks.length === 0
      ? 0
      : allPointed && pointsTotal > 0
        ? Math.round((pointsDone / pointsTotal) * 100)
        : Math.round((byStatus.done / tasks.length) * 100);

  const start = day(ctx.startDate);
  const end = day(ctx.endDate);
  const spanDays = Math.max(1, (end - start) / DAY + 1);
  const elapsedDays = clamp((today - start) / DAY + 1, 0, spanDays);
  const elapsedPct = Math.round((elapsedDays / spanDays) * 100);
  const daysLeft = Math.max(0, Math.round((end - today) / DAY));

  const overdue = open.filter((t) => t.dueDate !== null && day(t.dueDate) < today).map((t) => t.key);
  const blocked = open.filter((t) => t.status === "blocked").map((t) => t.key);
  const blockedWithoutReason = open.filter((t) => t.status === "blocked" && !t.blockedReason).map((t) => t.key);
  const stale = open
    .filter((t) => t.status !== "blocked" && (today - day(t.updatedAt)) / DAY > staleDays)
    .map((t) => t.key);
  const unassigned = open.filter((t) => t.assignee === null).map((t) => t.key);

  return {
    total: tasks.length,
    byStatus,
    pointsTotal,
    pointsDone,
    completionPct,
    completionBasis: allPointed ? "points" : "count",
    elapsedPct,
    daysLeft,
    onTrack: completionPct >= elapsedPct - ON_TRACK_TOLERANCE,
    overdue,
    blocked,
    blockedWithoutReason,
    stale,
    unassigned,
    mustCover: unique([...blocked, ...overdue]),
  };
}

/** Every number a reader may legitimately see in the narrative. */
export function allowedNumbers(m: SprintMetrics, ctx: SprintContext): Set<number> {
  const nums = [
    m.total,
    m.pointsTotal,
    m.pointsDone,
    m.completionPct,
    m.elapsedPct,
    m.daysLeft,
    m.overdue.length,
    m.blocked.length,
    m.stale.length,
    m.unassigned.length,
    m.blockedWithoutReason.length,
    ...Object.values(m.byStatus),
  ];
  for (const d of [ctx.startDate, ctx.endDate, ctx.today]) {
    const [y, mo, da] = d.split("-").map(Number);
    nums.push(y!, mo!, da!);
  }
  for (const n of ctx.sprintName.match(/\d+/g) ?? []) nums.push(Number(n));
  return new Set(nums);
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const unique = <T>(xs: T[]) => [...new Set(xs)];

import { Task, type DataIssue, type SourceResult } from "../schema.js";

/** Validates loosely-typed records; invalid ones become DataIssues instead of crashing the run. */
export function normalize(records: { ref: string; draft: unknown }[]): SourceResult {
  const tasks: Task[] = [];
  const dataIssues: DataIssue[] = [];
  const seen = new Set<string>();
  for (const { ref, draft } of records) {
    const r = Task.safeParse(draft);
    if (!r.success) {
      dataIssues.push({ ref, problem: r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("；") });
      continue;
    }
    if (seen.has(r.data.key)) {
      dataIssues.push({ ref, problem: `重複的任務編號 ${r.data.key}` });
      continue;
    }
    seen.add(r.data.key);
    tasks.push(r.data);
  }
  return { tasks, dataIssues };
}

/** Maps a workflow status name to the normalized status. Unknown names are left as-is so validation reports them. */
export function mapStatus(name: string, category?: string): string {
  const s = name.toLowerCase();
  if (/block|卡關|阻塞|hold/.test(s)) return "blocked";
  if (/review|審查|qa|驗收/.test(s)) return "in_review";
  if (category === "done" || /done|完成|closed|resolved/.test(s)) return "done";
  if (category === "indeterminate" || /progress|進行|doing/.test(s)) return "in_progress";
  if (category === "new" || /to ?do|待辦|backlog|open/.test(s)) return "todo";
  return name;
}

export function mapType(name: string | undefined): string {
  const s = (name ?? "").toLowerCase();
  if (/bug|缺陷|錯誤/.test(s)) return "bug";
  if (/design|設計/.test(s)) return "design";
  if (/chore|task|雜項|維運/.test(s)) return "chore";
  return "feature";
}

import { allowedNumbers, type SprintMetrics } from "./metrics.js";
import { DigestNarrative, type SprintContext, type Task } from "./schema.js";

export interface ValidationResult {
  ok: boolean;
  narrative?: DigestNarrative;
  errors: string[];
}

const KEY_RE = /\b[A-Z][A-Z0-9]+-\d+\b/g;
/** Stand-alone numbers only: the 4 in "GA4" or the 5 in "H5" is part of a name, not a figure. */
const NUMBER_RE = /(?<![A-Za-z0-9.])\d+(?:\.\d+)?(?![A-Za-z0-9])/g;

/**
 * Guardrails applied to every LLM answer before anyone sees it.
 *  G1 schema        – valid JSON matching DigestNarrative
 *  G2 ticket keys   – every cited key exists in this sprint
 *  G3 numbers       – every number in the text equals a computed metric or a task field
 *  G4 coverage      – every blocked / overdue ticket appears in a risk item
 *  G5 owner         – a risk owner is the assignee of one of its tickets
 */
export function validateNarrative(raw: string, tasks: Task[], m: SprintMetrics, ctx: SprintContext): ValidationResult {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripFence(raw));
  } catch {
    return { ok: false, errors: ["G1 回傳內容不是合法 JSON"] };
  }
  const parsed = DigestNarrative.safeParse(parsedJson);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `G1 欄位 ${i.path.join(".") || "(root)"}：${i.message}`),
    };
  }
  const n = parsed.data;
  const errors: string[] = [];
  const byKey = new Map(tasks.map((t) => [t.key, t]));

  // G2
  const cited = new Set<string>();
  for (const k of [...n.risks.flatMap((r) => r.ticketKeys), ...n.highlights.flatMap((h) => h.ticketKeys)]) cited.add(k);
  const freeText = [n.headline, n.summary, ...n.risks.flatMap((r) => [r.reason, r.suggestedAction]), ...n.highlights.map((h) => h.text), ...n.questionsForPM].join("\n");
  for (const k of freeText.match(KEY_RE) ?? []) cited.add(k);
  for (const k of cited) if (!byKey.has(k)) errors.push(`G2 引用了不存在的任務 ${k}`);

  // G3 — numbers may only come from metrics, sprint dates, or the cited tasks' own fields
  const allowed = allowedNumbers(m, ctx);
  for (const t of tasks) {
    if (t.storyPoints !== null) allowed.add(t.storyPoints);
    if (t.dueDate) t.dueDate.split("-").forEach((x) => allowed.add(Number(x)));
    for (const x of t.title.match(/\d+/g) ?? []) allowed.add(Number(x));
  }
  const ticketNumbers = new Set([...cited].map((k) => Number(k.split("-")[1])));
  for (const text of freeText.split("\n")) {
    const withoutKeys = text.replace(KEY_RE, "");
    for (const raw of withoutKeys.match(NUMBER_RE) ?? []) {
      const v = Number(raw);
      if (!allowed.has(v) && !ticketNumbers.has(v)) errors.push(`G3 數字 ${raw} 不在計算結果中（只能引用系統提供的數字）`);
    }
  }

  // G4
  const riskKeys = new Set(n.risks.flatMap((r) => r.ticketKeys));
  for (const k of m.mustCover) if (!riskKeys.has(k)) errors.push(`G4 卡關或逾期任務 ${k} 未列入風險`);

  // G5
  for (const r of n.risks) {
    if (r.owner === null) continue;
    const owners = r.ticketKeys.map((k) => byKey.get(k)?.assignee).filter(Boolean);
    if (!owners.includes(r.owner)) errors.push(`G5 風險負責人 ${r.owner} 不是 ${r.ticketKeys.join(", ")} 的負責人`);
  }

  return errors.length ? { ok: false, errors } : { ok: true, narrative: n, errors: [] };
}

function stripFence(s: string): string {
  const t = s.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return m ? m[1]! : t;
}

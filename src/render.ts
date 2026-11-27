import type { DigestResult } from "./digest.js";

const SEVERITY = { high: "高", medium: "中", low: "低" } as const;
const STATUS = { todo: "待辦", in_progress: "進行中", in_review: "審查中", blocked: "卡關", done: "完成" } as const;

export function renderMarkdown(r: DigestResult): string {
  const { ctx, metrics: m, narrative: n } = r;
  const lines: string[] = [];
  lines.push(`# ${ctx.sprintName} 進度摘要（${ctx.today}）`, "");
  lines.push(`> **${n.headline}**`, "");
  lines.push(n.summary, "");

  lines.push("## 關鍵數字", "");
  lines.push("| 指標 | 數值 |", "|---|---|");
  lines.push(`| 完成度（${m.completionBasis === "points" ? "依點數" : "依件數"}） | ${m.completionPct}%（${m.pointsDone}/${m.pointsTotal} 點） |`);
  lines.push(`| 時間進度 | ${m.elapsedPct}%（剩 ${m.daysLeft} 天） |`);
  lines.push(`| 狀態分布 | ${Object.entries(m.byStatus).map(([k, v]) => `${STATUS[k as keyof typeof STATUS]} ${v}`).join("・")} |`);
  lines.push(`| 卡關／逾期／未更新／未指派 | ${m.blocked.length}／${m.overdue.length}／${m.stale.length}／${m.unassigned.length} |`, "");

  if (n.risks.length) {
    lines.push("## 風險與建議行動", "");
    lines.push("| 嚴重度 | 任務 | 原因 | 建議行動 | 負責人 |", "|---|---|---|---|---|");
    for (const x of n.risks) {
      lines.push(`| ${SEVERITY[x.severity]} | ${x.ticketKeys.join(", ")} | ${x.reason} | ${x.suggestedAction} | ${x.owner ?? "（未指派）"} |`);
    }
    lines.push("");
  }
  if (n.highlights.length) {
    lines.push("## 本週完成亮點", "", ...n.highlights.map((h) => `- ${h.ticketKeys.join(", ")}：${h.text}`), "");
  }
  if (n.questionsForPM.length) {
    lines.push("## 需要 PM 決策", "", ...n.questionsForPM.map((q) => `- ${q}`), "");
  }
  if (r.dataIssues.length) {
    lines.push("## 資料問題（未納入統計）", "", ...r.dataIssues.map((d) => `- ${d.ref}：${d.problem}`), "");
  }
  const how =
    r.mode === "llm"
      ? `由 ${r.model} 撰寫，第 ${r.attempts} 次輸出通過全部檢核`
      : r.mode === "fallback"
        ? `模型輸出 ${r.attempts} 次未通過檢核，改用規則產生的摘要`
        : "沒有任務資料，未呼叫模型";
  lines.push("---", `<sub>數字由程式計算；${how}。</sub>`, "");
  return lines.join("\n");
}

/** Short plain-text version for chat tools (Google Chat / Slack). */
export function renderChat(r: DigestResult): string {
  const { metrics: m, narrative: n } = r;
  const top = n.risks.slice(0, 3).map((x) => `• [${SEVERITY[x.severity]}] ${x.ticketKeys.join(", ")} ${x.reason}`);
  return [`*${r.ctx.sprintName}｜${n.headline}*`, `完成 ${m.completionPct}%／時間 ${m.elapsedPct}%／卡關 ${m.blocked.length}／逾期 ${m.overdue.length}`, ...top].join("\n");
}

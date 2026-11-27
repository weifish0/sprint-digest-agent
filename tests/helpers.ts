import type { LlmClient, LlmRequest } from "../src/llm.js";
import type { DigestNarrative } from "../src/schema.js";

/** Returns scripted answers in order and records every request it received. */
export class ScriptedLlm implements LlmClient {
  readonly name = "scripted";
  readonly calls: LlmRequest[] = [];
  constructor(private answers: (string | DigestNarrative | Error)[]) {}
  async complete(req: LlmRequest): Promise<string> {
    this.calls.push(req);
    const next = this.answers.shift();
    if (next === undefined) throw new Error("ScriptedLlm ran out of answers");
    if (next instanceof Error) throw next;
    return typeof next === "string" ? next : JSON.stringify(next);
  }
}

/** A narrative that passes every guardrail for fixtures/sprint-42.json. */
export const goodNarrative = (): DigestNarrative => ({
  headline: "Sprint 42 完成 47%，時間已過 75%，進度落後",
  summary: "目前完成 23/49 點，剩 3 天。主要卡在獎勵規則待營運確認與排行榜 API，桌機版設計稿也已逾期，建議本週先確保簽到流程可上線。",
  risks: [
    { ticketKeys: ["WEB-110"], severity: "high", reason: "排行榜 API 卡關且未填寫原因", suggestedAction: "今天站會釐清卡點，必要時改用快取版排行榜", owner: "Jay" },
    { ticketKeys: ["WEB-103"], severity: "medium", reason: "等待營運確認每日獎勵上限，已逾期", suggestedAction: "PM 直接約營運窗口今日回覆", owner: "Jay" },
    { ticketKeys: ["WEB-106"], severity: "medium", reason: "桌機版設計稿審查中但已逾期", suggestedAction: "與前端確認可先依手機版切版", owner: "Ivy" },
    { ticketKeys: ["WEB-107"], severity: "low", reason: "埋點規格尚未指派", suggestedAction: "指派給前端或數據窗口", owner: null },
  ],
  highlights: [{ ticketKeys: ["WEB-102"], text: "簽到領獎 API 已串接完成" }],
  questionsForPM: ["若獎勵規則週三前仍未確認，是否延後簽到功能？"],
});

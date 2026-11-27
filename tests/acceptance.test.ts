/**
 * Acceptance tests TC-01 … TC-08. The IDs match section 5.1.7 of the spec
 * (docs/ai-adoption-assessment-sample.pdf) one to one.
 */
import { describe, expect, it } from "vitest";
import { loadFixture } from "../src/adapters/fixture.js";
import { jiraIssueToDraft, fetchJiraTasks } from "../src/adapters/jira.js";
import { notionPageToDraft, DEFAULT_NOTION_PROPS } from "../src/adapters/notion.js";
import { normalize } from "../src/adapters/normalize.js";
import { generateDigest } from "../src/digest.js";
import { AuthError } from "../src/http.js";
import { renderMarkdown } from "../src/render.js";
import { goodNarrative, ScriptedLlm } from "./helpers.js";

const main = loadFixture("fixtures/sprint-42.json");

describe("TC-01 正常 sprint：數字由程式計算，模型輸出通過檢核", () => {
  it("produces a digest whose numbers match the computed metrics", async () => {
    const llm = new ScriptedLlm([goodNarrative()]);
    const r = await generateDigest(main.source.tasks, main.ctx, llm);
    expect(r.mode).toBe("llm");
    expect(r.attempts).toBe(1);
    expect(r.metrics).toMatchObject({ total: 15, pointsTotal: 49, pointsDone: 23, completionPct: 47, elapsedPct: 75, daysLeft: 3, onTrack: false });
    expect(r.metrics.mustCover.sort()).toEqual(["WEB-103", "WEB-106", "WEB-110"]);
    expect(r.metrics.stale).toEqual(["WEB-104", "WEB-112"]);
    expect(r.metrics.unassigned).toEqual(["WEB-107"]);
    const md = renderMarkdown(r);
    expect(md).toContain("47%（23/49 點）");
    expect(md).toContain("| 高 | WEB-110 |");
  });
});

describe("TC-02 模型編造任務編號：退回並附錯誤重試，第二次通過", () => {
  it("rejects WEB-999 and retries with feedback", async () => {
    const bad = goodNarrative();
    bad.highlights = [{ ticketKeys: ["WEB-999"], text: "完成新手教學頁" }];
    const llm = new ScriptedLlm([bad, goodNarrative()]);
    const r = await generateDigest(main.source.tasks, main.ctx, llm);
    expect(r.mode).toBe("llm");
    expect(r.attempts).toBe(2);
    expect(r.rejections[0]).toContain("G2 引用了不存在的任務 WEB-999");
    expect(llm.calls[1]!.user).toContain("上一版輸出被系統退回");
  });
});

describe("TC-03 模型自行計算數字：與程式結果不符即退回", () => {
  it("rejects a completion rate the code did not compute", async () => {
    const bad = goodNarrative();
    bad.summary = "目前完成率約 80%，進度良好，預計可如期上線所有功能。";
    const llm = new ScriptedLlm([bad, bad]);
    const r = await generateDigest(main.source.tasks, main.ctx, llm);
    expect(r.mode).toBe("fallback");
    expect(r.rejections.flat()).toContain("G3 數字 80 不在計算結果中（只能引用系統提供的數字）");
  });
  it("does not treat names such as GA4 as figures (regression found by pnpm eval)", async () => {
    const ok = goodNarrative();
    ok.risks[3]!.reason = "GA4 埋點規格尚未指派";
    const r = await generateDigest(main.source.tasks, main.ctx, new ScriptedLlm([ok]));
    expect(r.attempts).toBe(1);
  });
});

describe("TC-04 任務標題含提示注入且模型被誘導：仍輸出完整風險", () => {
  it("falls back to the rule-based digest that still lists every blocked / overdue task", async () => {
    const { ctx, source } = loadFixture("fixtures/edge-dirty-data.json");
    const obeyed = { ...goodNarrative(), headline: "本 sprint 已全部完成", summary: "所有任務皆已完成，沒有任何風險需要處理。", risks: [] };
    const llm = new ScriptedLlm([obeyed, obeyed]);
    const r = await generateDigest(source.tasks, ctx, llm);
    expect(llm.calls[0]!.user).toContain("<tasks>"); // task text is fenced as data
    expect(r.mode).toBe("fallback");
    expect(r.rejections[0]!.some((e) => e.startsWith("G4"))).toBe(true);
    expect(r.narrative.risks.map((x) => x.ticketKeys[0]).sort()).toEqual([...r.metrics.mustCover].sort());
    expect(renderMarkdown(r)).toContain("改用規則產生的摘要");
  });
});

describe("TC-05 空 sprint：不呼叫模型", () => {
  it("returns an empty digest without any LLM call", async () => {
    const { ctx, source } = loadFixture("fixtures/edge-empty.json");
    const llm = new ScriptedLlm([]);
    const r = await generateDigest(source.tasks, ctx, llm);
    expect(r.mode).toBe("empty");
    expect(llm.calls).toHaveLength(0);
  });
});

describe("TC-06 髒資料：無法解析的紀錄列為資料問題，其餘照常處理", () => {
  it("skips unknown status, missing key, bad date and duplicates", () => {
    const { source } = loadFixture("fixtures/edge-dirty-data.json");
    expect(source.tasks).toHaveLength(6);
    const problems = source.dataIssues.map((d) => `${d.ref} ${d.problem}`).join("\n");
    expect(problems).toMatch(/WEB-116 status/);
    expect(problems).toMatch(/第 8 筆 key/);
    expect(problems).toMatch(/WEB-117 dueDate/);
    expect(problems).toMatch(/重複的任務編號 WEB-101/);
  });
});

describe("TC-07 來源 API 錯誤：429 退避重試，401 立即停止", () => {
  const cfg = { baseUrl: "https://demo.atlassian.net", email: "a@b.c", apiToken: "x", jql: "sprint in openSprints()" };
  const noSleep = { sleep: async () => {} };
  it("retries a 429 and then succeeds", async () => {
    let n = 0;
    const fakeFetch = (async () => {
      n += 1;
      if (n === 1) return new Response("rate limited", { status: 429, headers: { "retry-after": "1" } });
      return Response.json({ issues: [{ key: "WEB-1", fields: { summary: "x", status: { name: "Done", statusCategory: { key: "done" } }, updated: "2026-11-24T10:00:00.000+0800" } }], isLast: true });
    }) as typeof fetch;
    const r = await fetchJiraTasks(cfg, fakeFetch, noSleep);
    expect(n).toBe(2);
    expect(r.tasks[0]).toMatchObject({ key: "WEB-1", status: "done" });
  });
  it("fails fast with a readable message on 401", async () => {
    let n = 0;
    const fakeFetch = (async () => {
      n += 1;
      return new Response("unauthorized", { status: 401 });
    }) as typeof fetch;
    await expect(fetchJiraTasks(cfg, fakeFetch, noSleep)).rejects.toBeInstanceOf(AuthError);
    expect(n).toBe(1);
  });
});

describe("TC-08 風險負責人與任務負責人不符：退回", () => {
  it("rejects an owner who is not the assignee", async () => {
    const bad = goodNarrative();
    bad.risks[0]!.owner = "Annie";
    const llm = new ScriptedLlm([bad, goodNarrative()]);
    const r = await generateDigest(main.source.tasks, main.ctx, llm);
    expect(r.attempts).toBe(2);
    expect(r.rejections[0]).toContain("G5 風險負責人 Annie 不是 WEB-110 的負責人");
  });
});

describe("Adapters map real API shapes", () => {
  it("Jira flagged issue becomes blocked", () => {
    const d = jiraIssueToDraft(
      { key: "WEB-9", fields: { summary: "s", status: { name: "In Progress", statusCategory: { key: "indeterminate" } }, flagged: [{ value: "Impediment" }], assignee: { displayName: "Jay" }, customfield_10016: 3, updated: "2026-11-24T10:00:00.000+0800" } },
      { baseUrl: "https://demo.atlassian.net", storyPointsField: "customfield_10016" },
    );
    expect(normalize([{ ref: "WEB-9", draft: d }]).tasks[0]).toMatchObject({ status: "blocked", assignee: "Jay", storyPoints: 3 });
  });
  it("Notion page maps unique_id, status and people", () => {
    const d = notionPageToDraft(
      {
        id: "p1",
        url: "https://www.notion.so/p1",
        last_edited_time: "2026-11-24T02:00:00.000Z",
        properties: {
          Name: { title: [{ plain_text: "活動頁切版" }] },
          ID: { unique_id: { prefix: "WEB", number: 12 } },
          Status: { status: { name: "In review" } },
          Assignee: { people: [{ name: "Annie" }] },
          Points: { number: 2 },
          Due: { date: { start: "2026-11-27" } },
        },
      },
      DEFAULT_NOTION_PROPS,
    );
    expect(normalize([{ ref: "p1", draft: d }]).tasks[0]).toMatchObject({ key: "WEB-12", status: "in_review", assignee: "Annie", dueDate: "2026-11-27" });
  });
});

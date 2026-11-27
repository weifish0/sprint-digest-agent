import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { generateDigest } from "./digest.js";
import { geminiFromEnv } from "./llm.js";
import { computeMetrics } from "./metrics.js";
import { renderMarkdown } from "./render.js";
import { loadSprint } from "./sources.js";

import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");

const server = new McpServer({ name: "sprint-digest", version: "0.1.0" });

const sourceArgs = {
  source: z.enum(["fixture", "jira", "notion"]).default("fixture").describe("任務資料來源"),
  fixturePath: z.string().optional().describe("source=fixture 時的 JSON 路徑"),
  sprintName: z.string().optional(),
  startDate: z.string().optional().describe("YYYY-MM-DD，source=jira/notion 時必填"),
  endDate: z.string().optional().describe("YYYY-MM-DD，source=jira/notion 時必填"),
};

type SourceArgs = { source: "fixture" | "jira" | "notion"; fixturePath?: string; sprintName?: string; startDate?: string; endDate?: string };
const load = (a: SourceArgs) =>
  loadSprint({
    source: a.source,
    fixturePath: a.fixturePath,
    sprint: { ...(a.sprintName && { sprintName: a.sprintName }), ...(a.startDate && { startDate: a.startDate }), ...(a.endDate && { endDate: a.endDate }) },
  });

server.registerTool(
  "sprint_metrics",
  {
    title: "Sprint 指標",
    description: "讀取任務並以程式計算完成度、卡關、逾期、未更新、未指派等指標（不呼叫 LLM，結果可直接引用）。",
    inputSchema: sourceArgs,
  },
  async (args) => {
    const { ctx, source } = await load(args);
    const metrics = computeMetrics(source.tasks, ctx);
    return { content: [{ type: "text", text: JSON.stringify({ sprint: ctx, metrics, dataIssues: source.dataIssues }, null, 2) }] };
  },
);

server.registerTool(
  "sprint_digest",
  {
    title: "Sprint 進度摘要",
    description: "產生通過 5 項檢核（schema、任務編號、數字、風險完整性、負責人）的進度摘要 Markdown；模型未通過時回傳規則摘要並標示 degraded。",
    inputSchema: sourceArgs,
  },
  async (args) => {
    const { ctx, source } = await load(args);
    const result = await generateDigest(source.tasks, ctx, geminiFromEnv(), source.dataIssues);
    return { content: [{ type: "text", text: renderMarkdown(result) }] };
  },
);

await server.connect(new StdioServerTransport());

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { generateDigest } from "./digest.js";
import { geminiFromEnv } from "./llm.js";
import { postToGoogleChat } from "./publish/google-chat.js";
import { renderChat, renderMarkdown } from "./render.js";
import { loadSprint, type SourceName } from "./sources.js";

if (existsSync(".env")) process.loadEnvFile(".env");

const { values } = parseArgs({
  options: {
    source: { type: "string", default: "fixture" },
    fixture: { type: "string" },
    sprint: { type: "string" },
    start: { type: "string" },
    end: { type: "string" },
    today: { type: "string" },
    out: { type: "string" },
    "post-chat": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  },
});

const log = (s: string) => process.stderr.write(`${s}\n`);

async function main() {
  const t0 = Date.now();
  const { ctx, source } = await loadSprint({
    source: values.source as SourceName,
    fixturePath: values.fixture,
    sprint: {
      ...(values.sprint && { sprintName: values.sprint }),
      ...(values.start && { startDate: values.start }),
      ...(values.end && { endDate: values.end }),
      ...(values.today && { today: values.today }),
    },
  });
  log(`▸ 來源 ${values.source}：讀到 ${source.tasks.length} 筆任務，${source.dataIssues.length} 筆資料問題`);

  const result = await generateDigest(source.tasks, ctx, geminiFromEnv(), source.dataIssues);
  result.rejections.forEach((errs, i) => log(`✗ 第 ${i + 1} 次輸出被退回：\n${errs.map((e) => `    - ${e}`).join("\n")}`));
  log(
    result.mode === "llm"
      ? `✓ ${result.model} 第 ${result.attempts} 次輸出通過 5 項檢核`
      : result.mode === "fallback"
        ? `! 模型未通過檢核，已改用規則摘要（degraded）`
        : `- 沒有任務，未呼叫模型`,
  );

  const md = renderMarkdown(result);
  if (values.out) {
    mkdirSync(dirname(values.out), { recursive: true });
    writeFileSync(values.out, md);
    log(`✓ 已輸出 ${values.out}`);
  }
  if (values["post-chat"]) {
    const url = process.env.GOOGLE_CHAT_WEBHOOK_URL;
    if (!url) throw new Error("--post-chat needs GOOGLE_CHAT_WEBHOOK_URL");
    await postToGoogleChat(url, renderChat(result));
    log("✓ 已發送到 Google Chat");
  }
  process.stdout.write(values.json ? JSON.stringify(result, null, 2) + "\n" : values.out ? "" : md);
  log(`  耗時 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
}

main().catch((err: Error) => {
  log(`✗ ${err.name}: ${err.message}`);
  process.exit(1);
});

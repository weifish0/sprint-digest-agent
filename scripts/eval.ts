/**
 * Live evaluation against the real model: runs every fixture N times and
 * reports how often the first answer passed each guardrail, how often a retry
 * was needed, and how often the rule-based fallback was used.
 *
 *   pnpm eval            # 3 runs per fixture
 *   pnpm eval -- --runs 10
 */
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadFixture } from "../src/adapters/fixture.js";
import { generateDigest } from "../src/digest.js";
import { geminiFromEnv } from "../src/llm.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const { values } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== "--"), options: { runs: { type: "string", default: "3" } } });
const runs = Number(values.runs);
const fixtures = ["fixtures/sprint-42.json", "fixtures/edge-dirty-data.json"];
const llm = geminiFromEnv();

console.log(`model ${llm.name}, ${runs} runs per fixture\n`);
for (const path of fixtures) {
  const { ctx, source } = loadFixture(path);
  const tally = { firstPass: 0, retried: 0, fallback: 0, ms: 0 };
  const guardrailHits: Record<string, number> = {};
  for (let i = 0; i < runs; i++) {
    const t0 = Date.now();
    const r = await generateDigest(source.tasks, ctx, llm, source.dataIssues);
    tally.ms += Date.now() - t0;
    if (r.mode === "fallback") tally.fallback++;
    else if (r.attempts === 1) tally.firstPass++;
    else tally.retried++;
    for (const e of r.rejections.flat()) {
      const g = e.slice(0, 2);
      guardrailHits[g] = (guardrailHits[g] ?? 0) + 1;
    }
  }
  console.log(`${path}`);
  console.log(`  first-pass ${tally.firstPass}/${runs}  passed-after-retry ${tally.retried}/${runs}  fallback ${tally.fallback}/${runs}  avg ${(tally.ms / runs / 1000).toFixed(1)}s`);
  console.log(`  guardrail rejections: ${Object.keys(guardrailHits).length ? JSON.stringify(guardrailHits) : "none"}\n`);
}

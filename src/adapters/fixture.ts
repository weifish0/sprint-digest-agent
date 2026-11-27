import { readFileSync } from "node:fs";
import { SprintContext, type SourceResult } from "../schema.js";
import { normalize } from "./normalize.js";

export interface FixtureFile {
  sprint: SprintContext;
  tasks: unknown[];
}

/** Local JSON export (e.g. a Jira CSV converted to JSON, or the demo data in fixtures/). */
export function loadFixture(path: string): { ctx: SprintContext; source: SourceResult } {
  const raw = JSON.parse(readFileSync(path, "utf8")) as FixtureFile;
  const ctx = SprintContext.parse(raw.sprint);
  const source = normalize(
    raw.tasks.map((t, i) => ({ ref: (t as { key?: string })?.key ?? `第 ${i + 1} 筆`, draft: t })),
  );
  return { ctx, source };
}

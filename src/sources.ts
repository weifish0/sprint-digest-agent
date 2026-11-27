import { fetchJiraTasks, jiraFromEnv } from "./adapters/jira.js";
import { loadFixture } from "./adapters/fixture.js";
import { fetchNotionTasks, notionFromEnv } from "./adapters/notion.js";
import { SprintContext, type SourceResult } from "./schema.js";

export type SourceName = "fixture" | "jira" | "notion";

export interface LoadOptions {
  source: SourceName;
  fixturePath?: string;
  /** Required for jira / notion: the sprint window. Fixtures carry their own. */
  sprint?: Partial<SprintContext>;
}

export async function loadSprint(opts: LoadOptions): Promise<{ ctx: SprintContext; source: SourceResult }> {
  if (opts.source === "fixture") {
    return loadFixture(opts.fixturePath ?? "fixtures/sprint-42.json");
  }
  const ctx = SprintContext.parse({
    team: process.env.TEAM_NAME ?? "Web Team",
    today: new Date().toISOString().slice(0, 10),
    ...opts.sprint,
  });
  const source = opts.source === "jira" ? await fetchJiraTasks(jiraFromEnv()) : await fetchNotionTasks(notionFromEnv());
  return { ctx, source };
}

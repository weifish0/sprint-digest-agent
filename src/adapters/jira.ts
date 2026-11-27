import { withRetry, type RetryOptions } from "../http.js";
import type { SourceResult } from "../schema.js";
import { mapStatus, mapType, normalize } from "./normalize.js";

export interface JiraConfig {
  baseUrl: string; // https://your-team.atlassian.net
  email: string;
  apiToken: string;
  jql: string; // e.g. project = WEB AND sprint in openSprints()
  storyPointsField?: string; // e.g. customfield_10016
  blockedReasonField?: string; // optional custom text field
}

interface JiraIssue {
  key: string;
  fields: Record<string, any>;
}

/** Jira Cloud REST v3 enhanced search (`/rest/api/3/search/jql`) with token pagination. */
export async function fetchJiraTasks(cfg: JiraConfig, fetchImpl: typeof fetch = fetch, retry: RetryOptions = {}): Promise<SourceResult> {
  const fields = ["summary", "status", "assignee", "issuetype", "duedate", "updated", "labels", "flagged"];
  if (cfg.storyPointsField) fields.push(cfg.storyPointsField);
  if (cfg.blockedReasonField) fields.push(cfg.blockedReasonField);
  const auth = Buffer.from(`${cfg.email}:${cfg.apiToken}`).toString("base64");

  const issues: JiraIssue[] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await withRetry(
      () =>
        fetchImpl(`${cfg.baseUrl.replace(/\/$/, "")}/rest/api/3/search/jql`, {
          method: "POST",
          headers: { authorization: `Basic ${auth}`, accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ jql: cfg.jql, fields, maxResults: 100, nextPageToken }),
        }),
      { service: "Jira", ...retry },
    );
    const body = (await res.json()) as { issues: JiraIssue[]; nextPageToken?: string; isLast?: boolean };
    issues.push(...body.issues);
    if (body.isLast !== false || !body.nextPageToken) break;
    nextPageToken = body.nextPageToken;
  }

  return normalize(
    issues.map((i) => ({ ref: i.key, draft: jiraIssueToDraft(i, cfg) })),
  );
}

export function jiraIssueToDraft(i: JiraIssue, cfg: Pick<JiraConfig, "baseUrl" | "storyPointsField" | "blockedReasonField">) {
  const f = i.fields;
  const flagged = Array.isArray(f.flagged) ? f.flagged.length > 0 : Boolean(f.flagged);
  const status = flagged ? "blocked" : mapStatus(f.status?.name ?? "", f.status?.statusCategory?.key);
  const points = cfg.storyPointsField ? f[cfg.storyPointsField] : null;
  const reason = cfg.blockedReasonField ? f[cfg.blockedReasonField] : null;
  return {
    key: i.key,
    title: f.summary,
    status,
    type: mapType(f.issuetype?.name),
    assignee: f.assignee?.displayName ?? null,
    storyPoints: typeof points === "number" ? points : null,
    dueDate: f.duedate ?? null,
    updatedAt: f.updated,
    blockedReason: typeof reason === "string" && reason.trim() ? reason.trim() : null,
    labels: f.labels ?? [],
    url: `${cfg.baseUrl.replace(/\/$/, "")}/browse/${i.key}`,
  };
}

export function jiraFromEnv(): JiraConfig {
  const need = (k: string) => {
    const v = process.env[k];
    if (!v) throw new Error(`${k} is not set (see .env.example)`);
    return v;
  };
  return {
    baseUrl: need("JIRA_BASE_URL"),
    email: need("JIRA_EMAIL"),
    apiToken: need("JIRA_API_TOKEN"),
    jql: process.env.JIRA_JQL || "sprint in openSprints() ORDER BY rank",
    storyPointsField: process.env.JIRA_STORY_POINTS_FIELD || undefined,
    blockedReasonField: process.env.JIRA_BLOCKED_REASON_FIELD || undefined,
  };
}

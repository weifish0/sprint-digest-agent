import { withRetry, type RetryOptions } from "../http.js";
import type { SourceResult } from "../schema.js";
import { mapStatus, mapType, normalize } from "./normalize.js";

/** Property names in the Notion task database. Override with NOTION_PROP_* env vars. */
export interface NotionPropertyMap {
  title: string;
  key: string; // unique_id property, e.g. "ID" -> WEB-101
  status: string;
  assignee: string;
  type: string;
  points: string;
  due: string;
  blockedReason: string;
  labels: string;
}

export const DEFAULT_NOTION_PROPS: NotionPropertyMap = {
  title: "Name",
  key: "ID",
  status: "Status",
  assignee: "Assignee",
  type: "Type",
  points: "Points",
  due: "Due",
  blockedReason: "Blocked Reason",
  labels: "Tags",
};

export interface NotionConfig {
  token: string;
  databaseId: string;
  props?: Partial<NotionPropertyMap>;
  /** Optional Notion filter object, e.g. only the current sprint. */
  filter?: unknown;
}

interface NotionPage {
  id: string;
  url: string;
  last_edited_time: string;
  properties: Record<string, any>;
}

export async function fetchNotionTasks(cfg: NotionConfig, fetchImpl: typeof fetch = fetch, retry: RetryOptions = {}): Promise<SourceResult> {
  const props = { ...DEFAULT_NOTION_PROPS, ...cfg.props };
  const pages: NotionPage[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const res = await withRetry(
      () =>
        fetchImpl(`https://api.notion.com/v1/databases/${cfg.databaseId}/query`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${cfg.token}`,
            "notion-version": "2022-06-28",
            "content-type": "application/json",
          },
          body: JSON.stringify({ page_size: 100, start_cursor: cursor, filter: cfg.filter }),
        }),
      { service: "Notion", ...retry },
    );
    const body = (await res.json()) as { results: NotionPage[]; has_more: boolean; next_cursor: string | null };
    pages.push(...body.results);
    if (!body.has_more || !body.next_cursor) break;
    cursor = body.next_cursor;
  }
  return normalize(pages.map((p) => ({ ref: `Notion ${p.url}`, draft: notionPageToDraft(p, props) })));
}

export function notionPageToDraft(p: NotionPage, props: NotionPropertyMap) {
  const get = (name: string) => p.properties[name];
  const text = (v: any): string | null => {
    const arr = v?.title ?? v?.rich_text;
    const s = Array.isArray(arr) ? arr.map((t: any) => t.plain_text).join("").trim() : "";
    return s || null;
  };
  const uid = get(props.key)?.unique_id;
  const statusName = get(props.status)?.status?.name ?? get(props.status)?.select?.name ?? "";
  return {
    key: uid ? `${uid.prefix ?? "TASK"}-${uid.number}` : undefined,
    title: text(get(props.title)),
    status: mapStatus(statusName),
    type: mapType(get(props.type)?.select?.name),
    assignee: get(props.assignee)?.people?.[0]?.name ?? null,
    storyPoints: get(props.points)?.number ?? null,
    dueDate: get(props.due)?.date?.start?.slice(0, 10) ?? null,
    updatedAt: p.last_edited_time,
    blockedReason: text(get(props.blockedReason)),
    labels: (get(props.labels)?.multi_select ?? []).map((t: any) => t.name),
    url: p.url,
  };
}

export function notionFromEnv(): NotionConfig {
  const token = process.env.NOTION_TOKEN;
  const databaseId = process.env.NOTION_DATABASE_ID;
  if (!token || !databaseId) throw new Error("NOTION_TOKEN and NOTION_DATABASE_ID must be set (see .env.example)");
  const props: Partial<NotionPropertyMap> = {};
  for (const k of Object.keys(DEFAULT_NOTION_PROPS) as (keyof NotionPropertyMap)[]) {
    const v = process.env[`NOTION_PROP_${k.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`];
    if (v) props[k] = v;
  }
  return { token, databaseId, props };
}

/** Starts the MCP server over stdio, lists its tools and calls sprint_metrics. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "pnpm", args: ["-s", "mcp"], stderr: "inherit" }));
const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));
const res = await client.callTool({ name: "sprint_metrics", arguments: { source: "fixture" } });
const text = (res.content as { type: string; text: string }[])[0]!.text;
const { metrics } = JSON.parse(text);
console.log("sprint_metrics →", JSON.stringify({ completionPct: metrics.completionPct, elapsedPct: metrics.elapsedPct, mustCover: metrics.mustCover }));
await client.close();

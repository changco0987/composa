import { expect, it } from "vitest";
import { connectSnippets } from "./routes/ApiKeysPage.tsx";

it("builds copy-ready MCP client setup", () => {
  const s = connectSnippets("cmp_abc", "https://example.test/mcp");
  expect(s.claudeCode).toBe('claude mcp add --transport http composa https://example.test/mcp --header "Authorization: Bearer cmp_abc"');
  expect(JSON.parse(s.json)).toEqual({ mcpServers: { composa: { type: "http", url: "https://example.test/mcp", headers: { Authorization: "Bearer cmp_abc" } } } });
});

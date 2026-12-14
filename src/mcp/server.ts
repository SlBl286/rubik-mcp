import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRubikMcpServer } from "./registerTools";

async function main() {
  const server = createRubikMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[rubik-mcp] MCP stdio server ready");
}

main().catch((err) => {
  console.error("[rubik-mcp] Fatal error:", err);
  process.exit(1);
});

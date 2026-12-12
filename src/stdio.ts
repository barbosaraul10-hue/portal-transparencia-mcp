// Execução local (Claude Code / Claude Desktop via comando), sem servidor HTTP.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { criarServidor } from "./server.js";

await criarServidor().connect(new StdioServerTransport());

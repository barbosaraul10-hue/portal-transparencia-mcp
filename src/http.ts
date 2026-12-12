import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { criarServidor } from "./server.js";
import { config } from "./config.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.json({ ok: true, servidor: "portal-transparencia-mcp" });
});

const rota = config.segredoUrl ? "/mcp/:segredo" : "/mcp";

function autorizado(req: express.Request): boolean {
  if (!config.segredoUrl) return true;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(String(req.params.segredo ?? "")), hash(config.segredoUrl));
}

app.post(rota, async (req, res) => {
  if (!autorizado(req)) {
    res.status(404).json({ erro: "não encontrado" });
    return;
  }
  // Modo sem sessão: um servidor e um transporte novos a cada requisição.
  const server = criarServidor();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (erro) {
    console.error(erro);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Erro interno" }, id: null });
    }
  }
});

// Sem sessão, não há fluxo GET (SSE) nem encerramento de sessão.
app.all(rota, (_req, res) => {
  res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Método não permitido" }, id: null });
});

app.listen(config.porta, () => {
  const caminho = config.segredoUrl ? "/mcp/<segredo>" : "/mcp";
  console.log(`Portal da Transparência MCP ouvindo em http://localhost:${config.porta}${caminho}`);
  if (!config.segredoUrl) console.warn("Aviso: MCP_SEGREDO_URL não definido; qualquer pessoa com a URL usa sua chave da API.");
  if (!config.chaveApi) console.warn("Aviso: PORTAL_TRANSPARENCIA_CHAVE não definida; as consultas vão falhar.");
});

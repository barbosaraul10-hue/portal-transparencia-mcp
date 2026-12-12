// Teste de ponta a ponta: sobe uma imitação da API do Portal, o servidor MCP e um cliente MCP.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";

const CHAVE = "chave-de-teste";
const spec = {
  openapi: "3.0.1",
  paths: {
    "/api-de-dados/receitas": {
      get: {
        tags: ["Receitas"],
        summary: "Consulta as receitas do Poder Executivo Federal",
        parameters: [
          { name: "anoInicio", in: "query", required: true, schema: { type: "integer", format: "int32" } },
          { name: "anoFim", in: "query", required: true, schema: { type: "integer", format: "int32" } },
          { name: "orgaoOrcamentario", in: "query", required: false, schema: { type: "string" } },
          { name: "orgao", in: "query", required: false, schema: { type: "string" } },
          { name: "pagina", in: "query", required: true, description: "Página consultada", schema: { type: "integer", default: 1 } },
        ],
      },
    },
    "/api-de-dados/viagens": {
      get: {
        tags: ["Viagens a serviço"],
        summary: "Consulta viagens por período",
        parameters: [
          { name: "dataIdaDe", in: "query", required: true, description: "Data de ida a partir de (DD/MM/AAAA)", schema: { type: "string" } },
          { name: "dataIdaAte", in: "query", required: true, schema: { type: "string" } },
          { name: "codigoOrgao", in: "query", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/pagina" },
        ],
      },
    },
    "/api-de-dados/viagens/{id}": {
      get: {
        tags: ["Viagens a serviço"],
        summary: "Consulta uma viagem pelo ID",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
      },
    },
    "/api-de-dados/servidores/remuneracao": {
      get: {
        tags: ["Servidores do Poder Executivo Federal"],
        summary: "Consulta remunerações de um servidor do Poder Executivo Federal pelo CPF ou idServidorAposentadoPensionista e mês/ano",
        parameters: [
          { name: "cpf", in: "query", schema: { type: "string" } },
          { name: "mesAno", in: "query", required: true, schema: { type: "integer" } },
          { $ref: "#/components/parameters/pagina" },
        ],
      },
    },
  },
  components: {
    parameters: { pagina: { name: "pagina", in: "query", required: true, schema: { type: "integer" } } },
  },
};

const receita = (i: number) => ({
  ano: 2025, id: i,
  orgaoSuperior: { codigo: "25000", descricao: "Ministério da Fazenda" },
  orgao: { codigo: "25201", descricao: "Receita Federal do Brasil" },
  unidadeGestora: { codigo: "170010", descricao: "COORD.-GERAL DE ORC. FIN. E CONTAB." },
  categoria: { codigo: "1", descricao: "Receitas Correntes" },
  origem: { codigo: "11", descricao: "Impostos, Taxas e Contribuições de Melhoria" },
  especie: { codigo: "111", descricao: "Impostos" },
  detalhamento: { codigo: "11130311", descricao: "IRPF - Principal" },
  valorPrevistoAtualizado: "1.000.000,50",
  valorRealizado: "750.000,25",
  valorLancado: "0,00",
});

const pedidos: string[] = [];
const mock = createServer((req, res) => {
  const url = new URL(req.url!, "http://x");
  pedidos.push(url.pathname + url.search);
  if (url.pathname === "/v3/api-docs") return res.end(JSON.stringify(spec));
  if (req.headers["chave-api-dados"] !== CHAVE) { res.statusCode = 401; return res.end("chave inválida"); }
  if (url.pathname === "/api-de-dados/receitas") {
    const pagina = Number(url.searchParams.get("pagina"));
    // 15 por página, 2 páginas cheias e uma com 3
    const n = pagina <= 2 ? 15 : pagina === 3 ? 3 : 0;
    return res.end(JSON.stringify(Array.from({ length: n }, (_, i) => receita(pagina * 100 + i))));
  }
  if (url.pathname === "/api-de-dados/viagens/42") return res.end(JSON.stringify({ id: 42, valorTotalViagem: "1.234,56" }));
  if (url.pathname === "/api-de-dados/viagens") { res.statusCode = 429; return res.end("Too Many Requests"); }
  res.statusCode = 404; res.end("[]");
});
await new Promise<void>((r) => mock.listen(4555, r));

const servidor = spawn(process.execPath, ["--import", "tsx", "src/http.ts"], {
  env: { ...process.env, PORT: "4556", PORTAL_TRANSPARENCIA_URL: "http://localhost:4555", PORTAL_TRANSPARENCIA_CHAVE: CHAVE, MCP_SEGREDO_URL: "abc123" },
  stdio: ["ignore", "pipe", "inherit"],
});
await new Promise<void>((r) => servidor.stdout!.on("data", (d) => String(d).includes("ouvindo") && r()));

try {
  // segredo errado → 404
  const negado = await fetch("http://localhost:4556/mcp/errado", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(negado.status, 404);

  const cliente = new Client({ name: "teste", version: "1" });
  await cliente.connect(new StreamableHTTPClientTransport(new URL("http://localhost:4556/mcp/abc123")));

  const { tools } = await cliente.listTools();
  console.log("ferramentas:", tools.map((t) => t.name).join(", "));
  assert.deepEqual(tools.map((t) => t.name).sort(), ["buscar_endpoints", "buscar_orgao", "consultar_api", "consultar_contratos", "consultar_emendas", "consultar_receitas", "consultar_servidores", "listar_categorias"]);
  assert.ok(tools.every((t) => t.annotations?.readOnlyHint === true));

  const json = async (nome: string, args: Record<string, unknown>) => {
    const r: any = await cliente.callTool({ name: nome, arguments: args });
    return { erro: Boolean(r.isError), texto: r.content[0].text as string };
  };

  const cats = JSON.parse((await json("listar_categorias", {})).texto);
  assert.equal(cats.totalEndpoints, 4);

  const busca = JSON.parse((await json("buscar_endpoints", { consulta: "remuneração de servidor" })).texto);
  assert.equal(busca[0].caminho, "/api-de-dados/servidores/remuneracao");
  const buscaViagem = JSON.parse((await json("buscar_endpoints", { consulta: "viagens" })).texto);
  assert.equal(buscaViagem[0].parametros.find((p: any) => p.nome === "pagina").obrigatorio, true, "$ref resolvido");

  // receitas com 3 páginas: soma e para quando a página vem incompleta
  const rec = JSON.parse((await json("consultar_receitas", { anoInicio: 2025, orgaoOrcamentario: "25000", paginas: 5 })).texto);
  assert.equal(rec.registros, 33);
  assert.equal(rec.totaisDestaConsulta.valorPrevistoAtualizado, 33_000_016.5);
  assert.equal(rec.totaisDestaConsulta.percentualRealizado, 75);
  assert.match(rec.observacao, /Todas as páginas/);
  console.log("receitas:", rec.totaisDestaConsulta);

  // filtro não aceito pela especificação é ignorado com aviso
  const rec2 = JSON.parse((await json("consultar_receitas", { anoInicio: 2025, unidadeGestora: "170010" })).texto);
  assert.match(rec2.aviso, /unidadeGestora/);
  assert.match(rec2.observacao, /pagina=2/);

  // parâmetro de caminho + conversão de valor
  const v = JSON.parse((await json("consultar_api", { caminho: "/api-de-dados/viagens/{id}", parametros: { id: 42 } })).texto);
  assert.equal(v.dados.valorTotalViagem, 1234.56);

  // validações
  const faltando = await json("consultar_api", { caminho: "/api-de-dados/viagens", parametros: { pagina: 1 } });
  assert.ok(faltando.erro && /dataIdaDe/.test(faltando.texto));
  const estranho = await json("consultar_api", { caminho: "/api-de-dados/receitas", parametros: { anoInicio: 2025, anoFim: 2025, pagina: 1, xpto: 1 } });
  assert.ok(estranho.erro && /xpto/.test(estranho.texto));
  const inexistente = await json("consultar_api", { caminho: "/api-de-dados/viagem" });
  assert.ok(inexistente.erro && /Parecidos/.test(inexistente.texto));
  const limite = await json("consultar_api", { caminho: "/api-de-dados/viagens", parametros: { dataIdaDe: "01/01/2025", dataIdaAte: "31/01/2025", codigoOrgao: "26000", pagina: 1 } });
  assert.ok(limite.erro && /429/.test(limite.texto));

  // a chave nunca vai na URL
  assert.ok(pedidos.every((p) => !p.includes(CHAVE)));
  await cliente.close();
  console.log("OK: todos os testes passaram");
} finally {
  servidor.kill();
  mock.closeAllConnections();
  mock.close();
}

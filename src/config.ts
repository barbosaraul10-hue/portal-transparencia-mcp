export const config = {
  /** Chave obtida em https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email */
  chaveApi: process.env.PORTAL_TRANSPARENCIA_CHAVE ?? "",
  urlBase: (process.env.PORTAL_TRANSPARENCIA_URL ?? "https://api.portaldatransparencia.gov.br").replace(/\/$/, ""),
  /** Opcional: caminho de um arquivo local com a especificação OpenAPI (útil em testes ou sem acesso a /v3/api-docs). */
  arquivoSpec: process.env.PORTAL_TRANSPARENCIA_SPEC_FILE,
  /** Segredo que forma a URL do conector: /mcp/<segredo>. Sem ele o servidor fica em /mcp, aberto. */
  segredoUrl: process.env.MCP_SEGREDO_URL ?? "",
  porta: Number(process.env.PORT ?? 3000),
  /** Limite de caracteres devolvidos ao Claude por chamada. */
  maxCaracteres: Number(process.env.MAX_CARACTERES ?? 60_000),
};

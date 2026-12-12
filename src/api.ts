import { config } from "./config.js";
import type { Endpoint } from "./catalogo.js";

export class ErroApi extends Error {}

/** Monta a URL a partir do endpoint do catálogo, validando os parâmetros contra a especificação. */
export function montarUrl(endpoint: Endpoint, parametros: Record<string, unknown>): URL {
  const validos = new Map(endpoint.parametros.map((p) => [p.nome, p]));
  const desconhecidos = Object.keys(parametros).filter((k) => !validos.has(k));
  if (desconhecidos.length) {
    throw new ErroApi(
      `Parâmetro(s) não aceito(s) por ${endpoint.caminho}: ${desconhecidos.join(", ")}. ` +
        `Aceitos: ${[...validos.keys()].join(", ") || "nenhum"}.`,
    );
  }
  const faltando = endpoint.parametros
    .filter((p) => p.obrigatorio && vazio(parametros[p.nome]))
    .map((p) => p.nome);
  if (faltando.length) {
    throw new ErroApi(`Parâmetro(s) obrigatório(s) ausente(s) em ${endpoint.caminho}: ${faltando.join(", ")}.`);
  }

  let caminho = endpoint.caminho;
  const url = new URL(config.urlBase);
  for (const p of endpoint.parametros) {
    const valor = parametros[p.nome];
    if (vazio(valor)) continue;
    if (p.em === "path") {
      caminho = caminho.replace(`{${p.nome}}`, encodeURIComponent(String(valor)));
    } else if (Array.isArray(valor)) {
      for (const v of valor) url.searchParams.append(p.nome, String(v));
    } else {
      url.searchParams.set(p.nome, String(valor));
    }
  }
  url.pathname = caminho;
  return url;
}

function vazio(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}

export async function chamarApi(url: URL, signal?: AbortSignal): Promise<unknown> {
  if (!config.chaveApi) {
    throw new ErroApi(
      "O servidor está sem a chave da API. Defina PORTAL_TRANSPARENCIA_CHAVE " +
        "(cadastro em https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email).",
    );
  }
  const sinais = [AbortSignal.timeout(60_000), ...(signal ? [signal] : [])];
  const resp = await fetch(url, {
    headers: { "chave-api-dados": config.chaveApi, accept: "application/json" },
    signal: AbortSignal.any(sinais),
  });
  const texto = await resp.text();
  if (!resp.ok) {
    throw new ErroApi(mensagemDeErro(resp.status, texto));
  }
  if (!texto.trim()) return [];
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

function mensagemDeErro(status: number, corpo: string): string {
  const trecho = corpo.slice(0, 500);
  switch (status) {
    case 401:
    case 403:
      return `A API recusou a chave (HTTP ${status}). Confira PORTAL_TRANSPARENCIA_CHAVE. ${trecho}`;
    case 429:
      return (
        "Limite de requisições da API atingido (HTTP 429). O Portal permite cerca de 90 requisições " +
        "por minuto das 6h à meia-noite e 300 por minuto de madrugada; alguns endpoints têm limite menor. " +
        "Espere um minuto antes de tentar de novo."
      );
    case 400:
      return `A API rejeitou os parâmetros (HTTP 400): ${trecho}`;
    case 404:
      return `Nada encontrado (HTTP 404): ${trecho}`;
    default:
      return `Erro da API do Portal (HTTP ${status}): ${trecho}`;
  }
}

/** URL sem segredo, para mostrar ao usuário (a chave vai no cabeçalho, nunca na URL). */
export function urlPublica(url: URL): string {
  return url.toString();
}

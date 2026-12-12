// Catálogo de endpoints montado a partir da especificação OpenAPI do Portal.
// A especificação é lida em tempo de execução, então endpoints novos aparecem sem mudar o código.
import { readFile } from "node:fs/promises";
import { config } from "./config.js";

export interface Parametro {
  nome: string;
  em: "path" | "query";
  obrigatorio: boolean;
  tipo?: string;
  formato?: string;
  descricao?: string;
  valoresPermitidos?: unknown[];
  exemplo?: unknown;
}

export interface Endpoint {
  caminho: string; // ex.: /api-de-dados/receitas
  categoria: string; // tag do OpenAPI, ex.: "Receitas"
  resumo: string;
  descricao?: string;
  parametros: Parametro[];
}

interface CacheCatalogo {
  endpoints: Endpoint[];
  carregadoEm: number;
}

let cache: CacheCatalogo | null = null;
let carregando: Promise<CacheCatalogo> | null = null;

const UM_DIA_MS = 24 * 60 * 60 * 1000;

export async function obterCatalogo(): Promise<Endpoint[]> {
  if (cache && Date.now() - cache.carregadoEm < UM_DIA_MS) return cache.endpoints;
  if (!carregando) {
    carregando = carregarCatalogo()
      .then((c) => (cache = c))
      .finally(() => (carregando = null));
  }
  try {
    return (await carregando).endpoints;
  } catch (erro) {
    // Se a recarga falhar, continua servindo o catálogo antigo.
    if (cache) return cache.endpoints;
    throw erro;
  }
}

async function carregarCatalogo(): Promise<CacheCatalogo> {
  const spec = await lerEspecificacao();
  return { endpoints: montarCatalogo(spec), carregadoEm: Date.now() };
}

async function lerEspecificacao(): Promise<any> {
  if (config.arquivoSpec) {
    return JSON.parse(await readFile(config.arquivoSpec, "utf8"));
  }
  const url = `${config.urlBase}/v3/api-docs`;
  const resp = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) {
    throw new Error(`Não foi possível ler a especificação da API (${url}): HTTP ${resp.status}`);
  }
  return resp.json();
}

export function montarCatalogo(spec: any): Endpoint[] {
  const endpoints: Endpoint[] = [];
  for (const [caminho, item] of Object.entries<any>(spec.paths ?? {})) {
    const op = item?.get;
    if (!op) continue; // a API de dados é só leitura; ignora qualquer outro método
    const comuns: any[] = item.parameters ?? [];
    const proprios: any[] = op.parameters ?? [];
    const todos = [...comuns, ...proprios]
      .map((p) => resolverRef(spec, p))
      .filter((p) => p && (p.in === "query" || p.in === "path"));
    endpoints.push({
      caminho,
      categoria: op.tags?.[0] ?? "Outros",
      resumo: (op.summary ?? "").trim(),
      descricao: op.description?.trim() || undefined,
      parametros: todos.map((p) => {
        const schema = resolverRef(spec, p.schema ?? {});
        return {
          nome: p.name,
          em: p.in,
          obrigatorio: Boolean(p.required) || p.in === "path",
          tipo: schema.type,
          formato: schema.format,
          descricao: p.description?.trim() || undefined,
          valoresPermitidos: schema.enum,
          exemplo: p.example ?? schema.example,
        };
      }),
    });
  }
  return endpoints.sort((a, b) => a.caminho.localeCompare(b.caminho));
}

function resolverRef(spec: any, obj: any): any {
  let atual = obj;
  for (let i = 0; i < 10 && atual?.$ref; i++) {
    const partes = String(atual.$ref).replace(/^#\//, "").split("/");
    atual = partes.reduce((o, k) => o?.[k], spec);
  }
  return atual ?? {};
}

// ---------- busca ----------

export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function tokens(texto: string): string[] {
  return normalizar(texto)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "por", "para", "com", "em", "um", "uma", "os", "as",
  "consulta", "consultar", "api", "dados", "pelo", "pela", "no", "na", "que", "e", "o", "a",
]);

export function buscarEndpoints(
  catalogo: Endpoint[],
  consulta: string,
  categoria?: string,
  limite = 8,
): Endpoint[] {
  const termos = tokens(consulta);
  const cat = categoria ? normalizar(categoria) : undefined;
  const candidatos = cat ? catalogo.filter((e) => normalizar(e.categoria).includes(cat)) : catalogo;
  if (termos.length === 0) return candidatos.slice(0, limite);

  const pontuados = candidatos.map((e) => {
    const campos = {
      caminho: normalizar(e.caminho),
      resumo: normalizar(e.resumo),
      categoria: normalizar(e.categoria),
      parametros: normalizar(e.parametros.map((p) => p.nome).join(" ")),
      descricao: normalizar(e.descricao ?? ""),
    };
    let pontos = 0;
    for (const t of termos) {
      // prefixo, para "servidor" casar com "servidores", "remuneracao" com "remuneracoes" etc.
      const raiz = t.length > 5 ? t.slice(0, t.length - 2) : t;
      if (campos.caminho.includes(raiz)) pontos += 4;
      if (campos.resumo.includes(raiz)) pontos += 3;
      if (campos.categoria.includes(raiz)) pontos += 2;
      if (campos.parametros.includes(raiz)) pontos += 1;
      if (campos.descricao.includes(raiz)) pontos += 1;
    }
    return { e, pontos };
  });
  return pontuados
    .filter((p) => p.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos || a.e.caminho.length - b.e.caminho.length)
    .slice(0, limite)
    .map((p) => p.e);
}

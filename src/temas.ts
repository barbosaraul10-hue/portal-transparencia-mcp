// Ferramentas prontas por tema: órgãos, emendas parlamentares, contratos e servidores.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { chamarApi, montarUrl } from "./api.js";
import { normalizar } from "./catalogo.js";
import { paraNumero } from "./valores.js";
import { acharEndpoint, arredondar, LEITURA, protegido, texto } from "./server.js";

/** Lê até `paginas` páginas seguidas e para quando uma página vem incompleta. */
export async function lerPaginas(
  caminho: string,
  filtros: Record<string, unknown>,
  pagina: number,
  paginas: number,
  signal?: AbortSignal,
) {
  const endpoint = await acharEndpoint(caminho);
  const limpos = Object.fromEntries(Object.entries(filtros).filter(([, v]) => v !== undefined && v !== ""));
  const registros: any[] = [];
  let ultima = pagina;
  let tamanho = 0;
  for (let p = pagina; p < pagina + paginas; p++) {
    const dados = await chamarApi(montarUrl(endpoint, { ...limpos, pagina: p }), signal);
    const lista = Array.isArray(dados) ? dados : [];
    ultima = p;
    tamanho = Math.max(tamanho, lista.length);
    registros.push(...lista);
    if (lista.length === 0 || lista.length < tamanho) break;
  }
  const talvezMais = tamanho > 0 && registros.length === paginas * tamanho;
  return {
    registros,
    paginasLidas: `${pagina}–${ultima}`,
    observacao: talvezMais
      ? `Pode haver mais registros: continue com pagina=${ultima + 1}. Totais e resumos cobrem só as páginas lidas.`
      : registros.length
        ? "Todas as páginas foram lidas; totais e resumos cobrem a consulta inteira."
        : "Nenhum registro encontrado com esses filtros.",
  };
}

const paginacao = {
  pagina: z.number().int().min(1).default(1).describe("Primeira página a ler"),
  paginas: z.number().int().min(1).max(10).default(3).describe("Quantas páginas seguidas ler (até 10; cada uma tem cerca de 15 registros)"),
};

/** Aceita dd/mm/aaaa ou aaaa-mm-dd e devolve dd/mm/aaaa, como a API espera. */
function dataBr(v: string): string {
  const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : v.trim();
}

function maiusculas(v?: string): string | undefined {
  return v?.trim() ? v.trim().toLocaleUpperCase("pt-BR") : undefined;
}

function somar<T>(itens: T[], campo: keyof T): number {
  return arredondar(itens.reduce((s, i) => s + (Number(i[campo]) || 0), 0));
}

/** Soma um campo numérico agrupando por uma chave, do maior para o menor. */
function resumir<T>(itens: T[], chave: (i: T) => string | undefined, campo: keyof T, limite = 10) {
  const mapa = new Map<string, { quantidade: number; total: number }>();
  for (const i of itens) {
    const k = chave(i) || "Sem informação";
    const atual = mapa.get(k) ?? { quantidade: 0, total: 0 };
    atual.quantidade++;
    atual.total += Number(i[campo]) || 0;
    mapa.set(k, atual);
  }
  return [...mapa.entries()]
    .map(([nome, v]) => ({ nome, quantidade: v.quantidade, total: arredondar(v.total) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limite);
}

export function registrarTemas(server: McpServer) {
  // ---------- órgãos ----------
  server.registerTool(
    "buscar_orgao",
    {
      title: "Buscar código de órgão",
      description:
        "Acha o código de um órgão federal pelo nome. Há dois cadastros: SIAFI (usado em receitas, despesas, contratos, licitações) e SIAPE (usado em servidores). Os códigos são diferentes entre eles, ex.: Ministério da Educação é 26000 no SIAFI e 15000 no SIAPE.",
      inputSchema: {
        nome: z.string().min(2).describe('Parte do nome, ex.: "Educação", "Saúde", "Polícia Federal"'),
        cadastro: z.enum(["siafi", "siape", "ambos"]).default("ambos"),
      },
      annotations: LEITURA,
    },
    async ({ nome, cadastro }, extra) =>
      protegido(async () => {
        // A busca da API diferencia maiúsculas e acentos: tenta as variações mais comuns.
        const base = nome.trim();
        const capitalizado = base.charAt(0).toLocaleUpperCase("pt-BR") + base.slice(1);
        const variantes = [...new Set([base, capitalizado, base.toLocaleUpperCase("pt-BR"), normalizar(base).toUpperCase()])];
        const cadastros = cadastro === "ambos" ? (["siafi", "siape"] as const) : ([cadastro] as const);
        const resultado: Record<string, { codigo: string; descricao: string }[]> = {};
        for (const c of cadastros) {
          const endpoint = await acharEndpoint(`/api-de-dados/orgaos-${c}`);
          const achados = new Map<string, string>();
          for (const v of variantes) {
            const dados = await chamarApi(montarUrl(endpoint, { descricao: v, pagina: 1 }), extra.signal);
            for (const o of Array.isArray(dados) ? dados : []) achados.set(String(o.codigo), String(o.descricao));
          }
          resultado[c] = [...achados.entries()].map(([codigo, descricao]) => ({ codigo, descricao }));
        }
        return texto({
          busca: nome,
          ...resultado,
          dica: "Use o código SIAFI em consultar_contratos e consultar_receitas, e o SIAPE em consultar_servidores.",
        });
      }),
  );

  // ---------- emendas parlamentares ----------
  server.registerTool(
    "consultar_emendas",
    {
      title: "Consultar emendas parlamentares",
      description:
        "Emendas parlamentares ao orçamento federal: autor, tipo, local do gasto, função/subfunção e valores empenhado, liquidado e pago, com totais e resumo por autor, função e local.",
      inputSchema: {
        ano: z.number().int().min(2014).max(2100).describe("Ano da emenda, ex.: 2024"),
        nomeAutor: z.string().optional().describe('Nome do parlamentar ou da bancada/comissão, ex.: "Luisa Canziani" (convertido para maiúsculas)'),
        tipoEmenda: z.string().optional().describe('Tipo, ex.: "Emenda Individual - Transferências com Finalidade Definida", "Emenda de Bancada"'),
        codigoFuncao: z.string().optional().describe("Código da função orçamentária, ex.: 10 (Saúde), 12 (Educação)"),
        codigoSubfuncao: z.string().optional(),
        numeroEmenda: z.string().optional(),
        codigoEmenda: z.string().optional(),
        ...paginacao,
      },
      annotations: LEITURA,
    },
    async ({ pagina, paginas, nomeAutor, ...filtros }, extra) =>
      protegido(async () => {
        const lido = await lerPaginas(
          "/api-de-dados/emendas",
          { ...filtros, nomeAutor: maiusculas(nomeAutor) },
          pagina,
          paginas,
          extra.signal,
        );
        const itens = lido.registros.map((e) => ({
          codigoEmenda: e.codigoEmenda,
          ano: e.ano,
          autor: e.nomeAutor ?? e.autor,
          tipo: e.tipoEmenda,
          numero: e.numeroEmenda,
          localidadeDoGasto: e.localidadeDoGasto,
          funcao: e.funcao,
          subfuncao: e.subfuncao,
          valorEmpenhado: paraNumero(e.valorEmpenhado) ?? 0,
          valorLiquidado: paraNumero(e.valorLiquidado) ?? 0,
          valorPago: paraNumero(e.valorPago) ?? 0,
          valorRestoPago: paraNumero(e.valorRestoPago) ?? 0,
        }));
        return texto({
          filtros: { ...filtros, nomeAutor: maiusculas(nomeAutor), paginas: lido.paginasLidas },
          registros: itens.length,
          totais: {
            valorEmpenhado: somar(itens, "valorEmpenhado"),
            valorLiquidado: somar(itens, "valorLiquidado"),
            valorPago: somar(itens, "valorPago"),
            valorRestoPago: somar(itens, "valorRestoPago"),
          },
          resumoPorAutor: resumir(itens, (i) => i.autor, "valorPago"),
          resumoPorFuncao: resumir(itens, (i) => i.funcao, "valorPago"),
          resumoPorLocal: resumir(itens, (i) => i.localidadeDoGasto, "valorPago"),
          observacao: lido.observacao + " Resumos ordenados pelo valor pago.",
          itens,
        });
      }),
  );

  // ---------- contratos ----------
  server.registerTool(
    "consultar_contratos",
    {
      title: "Consultar contratos",
      description:
        "Contratos do Poder Executivo Federal de um órgão (código SIAFI) num período de vigência: objeto, fornecedor (nome e CNPJ/CPF), datas e valores, com total e resumo por fornecedor. Ache o código com buscar_orgao.",
      inputSchema: {
        codigoOrgao: z.string().optional().describe("Código SIAFI do órgão, ex.: 26000 (Ministério da Educação). Informe este ou codUG."),
        codUG: z.string().optional().describe("Código da unidade gestora, alternativa ao órgão"),
        dataInicial: z.string().describe("Início da vigência, dd/mm/aaaa (ex.: 01/01/2025)"),
        dataFinal: z.string().describe("Fim da vigência, dd/mm/aaaa (ex.: 31/03/2025)"),
        ...paginacao,
      },
      annotations: LEITURA,
    },
    async ({ codigoOrgao, codUG, dataInicial, dataFinal, pagina, paginas }, extra) =>
      protegido(async () => {
        if (!codigoOrgao && !codUG) {
          return { isError: true, content: [{ type: "text", text: "Informe codigoOrgao (SIAFI) ou codUG. Use buscar_orgao para achar o código." }] };
        }
        const filtros = { codigoOrgao, codUG, dataInicial: dataBr(dataInicial), dataFinal: dataBr(dataFinal) };
        const lido = await lerPaginas("/api-de-dados/contratos", filtros, pagina, paginas, extra.signal);
        const itens = lido.registros.map((c) => ({
          id: c.id,
          numero: c.numero,
          objeto: String(c.objeto ?? "").replace(/^Objeto:\s*/i, ""),
          situacao: c.situacaoContrato,
          modalidadeCompra: c.modalidadeCompra,
          fornecedor: c.fornecedor?.nome,
          documentoFornecedor: c.fornecedor?.cnpjFormatado || c.fornecedor?.cpfFormatado || undefined,
          unidadeGestora: c.unidadeGestora?.nome,
          orgao: c.unidadeGestora?.orgaoVinculado?.nome,
          dataAssinatura: c.dataAssinatura,
          inicioVigencia: c.dataInicioVigencia,
          fimVigencia: c.dataFimVigencia,
          valorInicial: paraNumero(c.valorInicialCompra) ?? 0,
          valorFinal: paraNumero(c.valorFinalCompra) ?? 0,
        }));
        return texto({
          filtros: { ...filtros, paginas: lido.paginasLidas },
          registros: itens.length,
          totais: { valorInicial: somar(itens, "valorInicial"), valorFinal: somar(itens, "valorFinal") },
          resumoPorFornecedor: resumir(itens, (i) => i.fornecedor, "valorFinal"),
          observacao: lido.observacao + " Resumo ordenado pelo valor final.",
          itens,
        });
      }),
  );

  // ---------- servidores ----------
  server.registerTool(
    "consultar_servidores",
    {
      title: "Consultar servidores",
      description:
        "Servidores do Poder Executivo Federal de um órgão (código SIAPE, não SIAFI; ex.: Ministério da Educação = 15000): nome, situação, cargo, função, unidade e UF, com resumo por cargo e situação. Ache o código com buscar_orgao (cadastro siape). CPFs vêm mascarados pela própria API.",
      inputSchema: {
        orgaoLotacao: z.string().optional().describe("Código SIAPE do órgão de lotação"),
        orgaoExercicio: z.string().optional().describe("Código SIAPE do órgão de exercício"),
        nome: z.string().optional().describe("Nome ou parte do nome do servidor (convertido para maiúsculas)"),
        situacao: z.enum(["ativo", "inativo", "pensionista"]).optional(),
        tipo: z.enum(["civil", "militar"]).optional(),
        codigoFuncaoCargo: z.string().optional().describe("Código da função ou cargo de confiança"),
        ...paginacao,
      },
      annotations: LEITURA,
    },
    async ({ orgaoLotacao, orgaoExercicio, nome, situacao, tipo, codigoFuncaoCargo, pagina, paginas }, extra) =>
      protegido(async () => {
        if (!orgaoLotacao && !orgaoExercicio) {
          return {
            isError: true,
            content: [{ type: "text", text: "Informe orgaoLotacao ou orgaoExercicio (código SIAPE). Use buscar_orgao com cadastro siape." }],
          };
        }
        const filtros = {
          orgaoServidorLotacao: orgaoLotacao,
          orgaoServidorExercicio: orgaoExercicio,
          nome: maiusculas(nome),
          situacaoServidor: situacao ? { ativo: 1, inativo: 2, pensionista: 3 }[situacao] : undefined,
          tipoServidor: tipo ? { civil: 1, militar: 2 }[tipo] : undefined,
          codigoFuncaoCargo,
        };
        const lido = await lerPaginas("/api-de-dados/servidores", filtros, pagina, paginas, extra.signal);
        const itens = lido.registros.map((r) => {
          const s = r.servidor ?? {};
          const ficha =
            r.fichasCargoEfetivo?.[0] ?? r.fichasFuncao?.[0] ?? r.fichasMilitar?.[0] ?? r.fichasDemaisSituacoes?.[0] ??
            r.fichasAposentadoria?.[0] ?? r.fichasPensaoCivil?.[0] ?? {};
          const funcao = s.funcao?.descricaoFuncaoCargo;
          return {
            idServidorAposentadoPensionista: s.idServidorAposentadoPensionista,
            nome: s.pessoa?.nome,
            cpf: s.pessoa?.cpfFormatado,
            situacao: s.situacao,
            tipo: s.tipoServidor,
            cargo: ficha.cargo,
            funcao: funcao && funcao !== "Sem informação" ? funcao : undefined,
            orgaoLotacao: s.orgaoServidorLotacao?.nome,
            unidade: ficha.uorgExercicio ?? ficha.uorgLotacao,
            uf: s.estadoExercicio?.sigla,
            ingressoServicoPublico: ficha.dataIngressoServicoPublico,
            afastado: s.flagAfastado === 1,
          };
        });
        const contar = (chave: (i: (typeof itens)[number]) => string | undefined) =>
          resumir(itens.map((i) => ({ ...i, um: 1 })), chave as any, "um").map(({ nome, quantidade }) => ({ nome, quantidade }));
        return texto({
          filtros: { ...filtros, paginas: lido.paginasLidas },
          registros: itens.length,
          resumoPorCargo: contar((i) => i.cargo),
          resumoPorSituacao: contar((i) => i.situacao),
          observacao:
            lido.observacao +
            " A remuneração individual (endpoint /api-de-dados/servidores/remuneracao via consultar_api) só costuma vir com o CPF completo do servidor.",
          itens,
        });
      }),
  );
}

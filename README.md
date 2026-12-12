# Conector MCP: Portal da Transparência

Conector MCP para a [API de dados do Portal da Transparência](https://api.portaldatransparencia.gov.br/swagger-ui/index.html) do Governo Federal (CGU). Cobre **todos os endpoints** da API: a lista é lida da própria especificação OpenAPI (`/v3/api-docs`), então endpoints novos aparecem sem mudar o código.

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `listar_categorias` | Categorias da API (Viagens, Servidores, Benefícios, Receitas, Contratos…) com exemplos |
| `buscar_endpoints` | Acha endpoints por assunto e mostra os parâmetros aceitos |
| `consultar_api` | Executa qualquer endpoint GET, valida os parâmetros e converte `valor*` de "1.234,56" para número |
| `consultar_receitas` | Receitas por período (anoInicio/anoFim), órgão e natureza, com valores numéricos, totais e % realizado; lê até 10 páginas |
| `buscar_orgao` | Acha o código de um órgão pelo nome, no SIAFI e no SIAPE (que usam códigos diferentes) |
| `consultar_emendas` | Emendas parlamentares por ano e autor, com totais e resumo por autor, função e local |
| `consultar_contratos` | Contratos de um órgão num período, com total e resumo por fornecedor |
| `consultar_servidores` | Servidores de um órgão (SIAPE), com resumo por cargo e situação |

Todas são só leitura. A chave vai no cabeçalho `chave-api-dados` e nunca aparece em URLs ou respostas.

## Configuração

| Variável | Obrigatória | Descrição |
|---|---|---|
| `PORTAL_TRANSPARENCIA_CHAVE` | sim | Sua chave ([cadastro](https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email)) |
| `MCP_SEGREDO_URL` | recomendada | Segredo da URL: o conector fica em `/mcp/<segredo>`. Sem ele, quem souber a URL usa sua chave |
| `PORT` | não | Porta HTTP (padrão 3000) |
| `PORTAL_TRANSPARENCIA_SPEC_FILE` | não | Arquivo local com a especificação, se não quiser baixá-la |
| `MAX_CARACTERES` | não | Tamanho máximo de cada resposta (padrão 60000) |

## Opção 1: remoto (Claude.ai, Desktop e celular)

Implante o `Dockerfile` em qualquer host Node (Render, Railway, Fly.io, Google Cloud Run, VPS) com as variáveis acima. Depois:

**Claude → Configurações → Conectores → Adicionar conector personalizado**, URL:

```
https://SEU-HOST/mcp/SEU_SEGREDO
```

Cloud Run: no Cloud Shell, dentro da pasta do projeto, rode `bash deploy-cloud-run.sh` (pede a chave, gera o segredo e mostra a URL do conector). Ou manualmente:

```bash
gcloud run deploy portal-transparencia-mcp --source . --region southamerica-east1 \
  --allow-unauthenticated \
  --set-env-vars PORTAL_TRANSPARENCIA_CHAVE=...,MCP_SEGREDO_URL=$(openssl rand -hex 24)
```

## Opção 2: local no Claude Code

```bash
npm install && npm run build
claude mcp add portal-transparencia --scope user \
  -e PORTAL_TRANSPARENCIA_CHAVE=SUA_CHAVE -- node "$PWD/dist/stdio.js"
```

## Desenvolvimento

```bash
npm install
npm test        # teste de ponta a ponta contra uma imitação da API
npm run dev     # servidor HTTP em http://localhost:3000/mcp
npx @modelcontextprotocol/inspector   # inspecionar as ferramentas
```

## Limites da API

Cerca de 90 requisições/minuto das 6h à meia-noite e 300/minuto de madrugada (alguns endpoints têm limite menor). O conector devolve uma mensagem clara quando o limite (HTTP 429) é atingido. Respostas vêm em páginas (normalmente 15 registros); use `pagina`.

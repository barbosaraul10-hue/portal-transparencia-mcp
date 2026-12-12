#!/usr/bin/env bash
# Implanta o conector no Google Cloud Run. Rode no Cloud Shell, dentro da pasta do projeto:
#   bash deploy-cloud-run.sh
set -euo pipefail

REGIAO="${REGIAO:-southamerica-east1}"   # São Paulo
SERVICO="${SERVICO:-portal-transparencia-mcp}"

PROJETO="$(gcloud config get-value project 2>/dev/null || true)"
if [[ -z "$PROJETO" ]]; then
  echo "Nenhum projeto selecionado. Seus projetos:"
  gcloud projects list --format="table(projectId,name)"
  read -rp "ID do projeto a usar: " PROJETO
  gcloud config set project "$PROJETO"
fi
echo "Projeto: $PROJETO | Região: $REGIAO"

if [[ -z "${PORTAL_TRANSPARENCIA_CHAVE:-}" ]]; then
  read -rsp "Chave da API do Portal da Transparência: " PORTAL_TRANSPARENCIA_CHAVE; echo
fi
SEGREDO="${MCP_SEGREDO_URL:-$(openssl rand -hex 24)}"

echo "Ativando os serviços necessários (pode levar 1–2 minutos na primeira vez)..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

echo "Construindo e implantando..."
gcloud run deploy "$SERVICO" \
  --source . \
  --region "$REGIAO" \
  --allow-unauthenticated \
  --memory 512Mi \
  --max-instances 2 \
  --set-env-vars "PORTAL_TRANSPARENCIA_CHAVE=${PORTAL_TRANSPARENCIA_CHAVE},MCP_SEGREDO_URL=${SEGREDO}" \
  --quiet

URL="$(gcloud run services describe "$SERVICO" --region "$REGIAO" --format='value(status.url)')"
echo
echo "Pronto. Teste: $(curl -s "$URL/")"
echo
echo "URL do conector (guarde; ela dá acesso à sua chave):"
echo "  $URL/mcp/$SEGREDO"
echo
echo "No Claude: Configurações → Conectores → Adicionar conector personalizado → cole a URL acima."

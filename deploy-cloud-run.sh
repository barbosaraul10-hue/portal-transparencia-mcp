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

# Mantém só letras e números (remove espaços e restos de colagem).
PORTAL_TRANSPARENCIA_CHAVE="$(printf '%s' "${PORTAL_TRANSPARENCIA_CHAVE:-}" | tr -cd '[:alnum:]')"
while [[ ${#PORTAL_TRANSPARENCIA_CHAVE} -lt 20 ]]; do
  read -rp "Cole a chave da API do Portal da Transparência e aperte Enter: " PORTAL_TRANSPARENCIA_CHAVE
  PORTAL_TRANSPARENCIA_CHAVE="$(printf '%s' "$PORTAL_TRANSPARENCIA_CHAVE" | tr -cd '[:alnum:]' | sed 's/^200//;s/201$//')"
  [[ ${#PORTAL_TRANSPARENCIA_CHAVE} -lt 20 ]] && echo "Chave vazia ou incompleta, tente de novo."
done
echo "Testando a chave..."
STATUS="$(curl -s -o /dev/null -w '%{http_code}' -H "chave-api-dados: ${PORTAL_TRANSPARENCIA_CHAVE}" \
  'https://api.portaldatransparencia.gov.br/api-de-dados/orgaos-siafi?pagina=1&descricao=Educa')"
if [[ "$STATUS" != "200" ]]; then
  echo "A API recusou a chave (HTTP $STATUS). Confira a chave e rode o script de novo."; exit 1
fi
echo "Chave OK."

if [[ "$(gcloud billing projects describe "$PROJETO" --format='value(billingEnabled)' 2>/dev/null)" != "True" ]]; then
  echo
  echo "O projeto $PROJETO está sem faturamento ativo, e o Cloud Run exige isso."
  echo "Ative aqui e depois rode o script de novo:"
  echo "  https://console.cloud.google.com/billing/linkedaccount?project=$PROJETO"
  exit 1
fi
SEGREDO="${MCP_SEGREDO_URL:-$(openssl rand -hex 24)}"

echo "Ativando os serviços necessários (pode levar 1–2 minutos na primeira vez)..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# Projetos novos: a conta de serviço padrão (usada pelo Cloud Build) vem sem permissão para montar a imagem.
NUMERO="$(gcloud projects describe "$PROJETO" --format='value(projectNumber)')"
CONTA_BUILD="${NUMERO}-compute@developer.gserviceaccount.com"
echo "Dando permissão de build à conta $CONTA_BUILD..."
gcloud projects add-iam-policy-binding "$PROJETO" \
  --member="serviceAccount:${CONTA_BUILD}" --role="roles/run.builder" \
  --condition=None --quiet >/dev/null
echo "Aguardando a permissão propagar (30 s)..."
sleep 30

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

#!/usr/bin/env bash
set -euo pipefail

# Despliega el build de Vite al bucket S3 del stack y crea una
# invalidación de CloudFront. Uso: ./scripts/deploy-frontend.sh [stack] [region]
STACK_NAME="${1:-neo-district-backend}"
AWS_REGION_VALUE="${2:-${AWS_REGION:-us-east-1}}"

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

npm run build

output_value() {
  aws cloudformation describe-stacks \
    --stack-name "$STACK_NAME" \
    --region "$AWS_REGION_VALUE" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" \
    --output text
}

BUCKET="$(output_value FrontendBucketName)"
DISTRIBUTION_ID="$(output_value CloudFrontDistributionId)"
WEBSITE_URL="$(output_value WebsiteUrl)"

if [[ -z "$BUCKET" || "$BUCKET" == "None" ]]; then
  echo "No se encontró FrontendBucketName en el stack $STACK_NAME." >&2
  exit 1
fi

aws s3 sync dist/ "s3://${BUCKET}/" --delete --region "$AWS_REGION_VALUE"

if [[ -n "$DISTRIBUTION_ID" && "$DISTRIBUTION_ID" != "None" ]]; then
  aws cloudfront create-invalidation \
    --distribution-id "$DISTRIBUTION_ID" \
    --paths '/*' \
    --region "$AWS_REGION_VALUE" >/dev/null
fi

echo "Frontend desplegado en: ${WEBSITE_URL}"

#!/usr/bin/env bash
# Alternativa inmediata sin CloudFront: S3 Static Website (HTTP, bucket público).
# Uso: ./scripts/deploy-frontend-s3.sh [bucket] [region]
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

AWS_REGION_VALUE="${2:-${AWS_REGION:-us-east-1}}"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="${1:-neo-district-conquest-${ACCOUNT_ID}}"

npm run build

aws s3api create-bucket --bucket "$BUCKET" --region "$AWS_REGION_VALUE" >/dev/null 2>&1 || true
aws s3api head-bucket --bucket "$BUCKET" --region "$AWS_REGION_VALUE" >/dev/null

aws s3api put-public-access-block \
  --bucket "$BUCKET" \
  --public-access-block-configuration BlockPublicAcls=false,IgnorePublicAcls=false,BlockPublicPolicy=false,RestrictPublicBuckets=false \
  --region "$AWS_REGION_VALUE"

aws s3api put-bucket-website \
  --bucket "$BUCKET" \
  --website-configuration '{"IndexDocument":{"Suffix":"index.html"},"ErrorDocument":{"Key":"index.html"}}' \
  --region "$AWS_REGION_VALUE"

aws s3api put-bucket-policy \
  --bucket "$BUCKET" \
  --policy "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"PublicReadForSite\",\"Effect\":\"Allow\",\"Principal\":\"*\",\"Action\":[\"s3:GetObject\"],\"Resource\":[\"arn:aws:s3:::$BUCKET/*\"]}]}" \
  --region "$AWS_REGION_VALUE"

aws s3 sync dist/ "s3://${BUCKET}/" --delete --exclude ".DS_Store" --region "$AWS_REGION_VALUE"

echo "Frontend desplegado en: http://${BUCKET}.s3-website-${AWS_REGION_VALUE}.amazonaws.com/"

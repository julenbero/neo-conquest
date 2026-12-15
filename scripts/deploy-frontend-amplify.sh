#!/usr/bin/env bash
# Despliega el build de Vite en Amplify Hosting (manual, sin repo Git).
# Uso: ./scripts/deploy-frontend-amplify.sh [app-id] [region]
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

AWS_REGION_VALUE="${2:-${AWS_REGION:-us-east-1}}"
APP_NAME="neo-district-conquest"
APP_ID="${1:-}"

npm run build

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
ZIP_PATH="$TMP_DIR/dist.zip"
python3 - "$ROOT_DIR/dist" "$ZIP_PATH" <<'PY'
import pathlib, sys, zipfile
root = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for path in sorted(root.rglob("*")):
        if path.is_file() and path.name != ".DS_Store":
            zf.write(path, path.relative_to(root).as_posix())
PY

if [[ -z "$APP_ID" ]]; then
  APP_ID="$(aws amplify list-apps --region "$AWS_REGION_VALUE" \
    --query "Apps[?name=='$APP_NAME'] | [0].appId" --output text)"
fi

if [[ -z "$APP_ID" || "$APP_ID" == "None" ]]; then
  APP_ID="$(aws amplify create-app \
    --name "$APP_NAME" \
    --platform WEB \
    --description "Neo-District Conquest frontend (manual static deployment)" \
    --region "$AWS_REGION_VALUE" \
    --query app.appId --output text)"
fi

if ! aws amplify get-branch --app-id "$APP_ID" --branch-name main \
  --region "$AWS_REGION_VALUE" >/dev/null 2>&1; then
  aws amplify create-branch \
    --app-id "$APP_ID" \
    --branch-name main \
    --stage PRODUCTION \
    --framework Web \
    --no-enable-auto-build \
    --region "$AWS_REGION_VALUE" >/dev/null
fi

DEPLOY_JSON="$TMP_DIR/deployment.json"
aws amplify create-deployment \
  --app-id "$APP_ID" \
  --branch-name main \
  --region "$AWS_REGION_VALUE" \
  --output json > "$DEPLOY_JSON"

JOB_ID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["jobId"])' "$DEPLOY_JSON")"
ZIP_URL="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["zipUploadUrl"])' "$DEPLOY_JSON")"

curl --silent --show-error --fail -T "$ZIP_PATH" "$ZIP_URL" >/dev/null

aws amplify start-deployment \
  --app-id "$APP_ID" \
  --branch-name main \
  --job-id "$JOB_ID" \
  --region "$AWS_REGION_VALUE" >/dev/null

while true; do
  STATUS="$(aws amplify get-job \
    --app-id "$APP_ID" \
    --branch-name main \
    --job-id "$JOB_ID" \
    --region "$AWS_REGION_VALUE" \
    --query 'job.summary.status' --output text)"
  case "$STATUS" in
    SUCCEED) break ;;
    FAILED|CANCELLED) echo "Amplify deployment failed with status: $STATUS" >&2; exit 1 ;;
  esac
  sleep 10
done

echo "Frontend desplegado en: https://main.${APP_ID}.amplifyapp.com/"

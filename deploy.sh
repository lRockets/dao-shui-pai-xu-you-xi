#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="dao-shui-pai-xu-you-xi"
REGION="us-east1"
PROJECT_NUMBER="22887711476"

echo "正在查找项目编号 ${PROJECT_NUMBER} 对应的 GCP Project ID..."
PROJECT_ID="$(gcloud projects list --filter="projectNumber=${PROJECT_NUMBER}" --format="value(projectId)" | head -n 1 || true)"

if [ -z "${PROJECT_ID}" ]; then
  echo ""
  echo "❌ 当前登录账号下未找到项目编号 ${PROJECT_NUMBER}。"
  echo "当前账号：$(gcloud config get-value account 2>/dev/null || echo '未登录')"
  echo "请确认在 Cloud Shell 右上角切换到了拥有该 Cloud Run 服务的 Google 账号，或手动指定项目 ID 运行："
  echo "  gcloud run deploy ${SERVICE_NAME} --project <你的PROJECT_ID> --region ${REGION} --source . --allow-unauthenticated"
  exit 1
fi

echo "✅ 已匹配项目：${PROJECT_ID}"
echo "🚀 开始构建并覆盖部署 Cloud Run 服务：${SERVICE_NAME} (${REGION})..."

gcloud run deploy "${SERVICE_NAME}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --source . \
  --allow-unauthenticated

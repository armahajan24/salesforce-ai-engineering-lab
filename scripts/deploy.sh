#!/usr/bin/env bash
# Deploy the lab metadata to the lab org and run ONLY this project's Apex tests.
# Usage: scripts/deploy.sh [org-alias]   (default: $HAL_ORG or LinkedinOrg)
set -euo pipefail
ORG="${1:-${HAL_ORG:-LinkedinOrg}}"
OUT="${HAL_DEPLOY_OUT:-evals/raw/last-deploy.json}"
mkdir -p "$(dirname "$OUT")"
sf project deploy start --target-org "$ORG" --source-dir force-app \
  --test-level RunSpecifiedTests --tests HalCaseResolutionServiceTest --tests HalEscalationTaskActionTest \
  --wait 30 --json > "$OUT" 2>/dev/null || true
mkdir -p evals/results
node scripts/summarize-deploy.mjs "$OUT" | tee evals/results/deploy-summary.txt

# Reproduce the results

Short version of `docs/setup.md` and `docs/results.md` for readers coming from a LinkedIn post. Use **your own Developer Edition org** only. Never a production org or an org that belongs to an employer or client.

## What you need

- Node.js 20+, the Salesforce CLI (`sf`), `openssl`, bash (Git Bash on Windows)
- A Salesforce Developer Edition org with Einstein generative AI available
- About an hour, plus the time the Models API arm needs if you run it (one call every ~2 minutes)

## Steps

Replace `<admin>` with your own admin alias every time. Do not rely on script defaults or your CLI default org.

```bash
# 0. Clone and create a local JWT certificate (never commit certs/)
mkdir -p certs
openssl req -x509 -sha256 -nodes -days 365 -newkey rsa:2048 \
  -keyout certs/hal-jwt.key -out certs/hal-jwt.crt -subj "/CN=hal-headless-lab"

# 1. Log in as admin
sf org login web --alias <admin>

# 2. Deploy metadata + this project's Apex tests only
#    (on a fresh org, deploy the Case sharing model first; see docs/setup.md)
scripts/deploy.sh <admin>

# 3. External Client App
node setup/render-eca.mjs <outDir> <your-email>
(cd <outDir> && sf project deploy start --target-org <admin> --source-dir force-app)

# 4. Integration user (least privilege, JWT, alias HalIntegration)
node setup/create-integration-user.mjs <admin> HalIntegration

# 5. Synthetic data
node scripts/load-synthetic-data.mjs <admin>

# 6. Checks and evals (from app/)
cd app && npm install
HAL_ADMIN_ORG=<admin> npx tsx scripts/live-checks.ts
node ../scripts/load-synthetic-data.mjs <admin>      # run from repo root to reset mutated cases
HAL_ADMIN_ORG=<admin> npx tsx scripts/run-evals.ts --runtime prompt-builder --repeat 3
npx tsx scripts/bench-classify.ts --arm prompt-builder

# 7. UC8 web app (from the repo root), then open http://127.0.0.1:5174
cd web && npm install && npm run build
cd ../app && npm run server
```

The Agentforce scripts need `HAL_AGENT_ID` set to your own agent's id. There is no default.

Prompt Builder templates need their version identifier pinned for your org (F13 in `docs/ai-experiment-log.md`, procedure in `docs/setup.md`).

## What to compare against

| Run | Committed result | File |
|---|---|---|
| Live checks | 18/18 | `evals/results/live-checks.md` |
| Agent eval x3 | 48/48, security 12/12, p50 6,493 ms | `evals/results/headless-eval-prompt-builder.repeat3.md` |
| Classification (Prompt Builder) | 28/28, p50 1,679 ms | `evals/results/classification-prompt-builder.json` |
| Apex tests | 13 run, 0 failures | `evals/results/deploy-summary.txt` |
| Agentforce Knowledge | 0/6 grounded | `evals/results/agentforce-knowledge.json` |
| UC8 web app (manual, one run per flow) | 2/2 flows, query 11/11 vs ground truth, 8/8 security checks; 52.9 s and 10.4 s wall time (single samples) | `evals/results/uc8-web-app.json` |

Your case numbers and latencies will differ. Model answers can differ between runs.

## What you cannot reproduce from this repo alone

- The Claude Code headless runtime and the direct Anthropic API arm were never run successfully here (F16). You can try them, but there is no baseline.
- Agentforce Knowledge grounding did not work here (F17). The UC5 setup steps are in `docs/setup.md`; Lightning Knowledge is an **irreversible** org setting.
- The Models API classification arm has no baseline: its only run failed (0/28 valid labels, F18 in `docs/ai-experiment-log.md`) and was not re-run. If you run it, expect pacing for the Developer Edition limit.

If you get a different result, the experiment log format in `.claude/skills/salesforce-ai-experiment-log/SKILL.md` is a good way to write it down.

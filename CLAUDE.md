# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this repo is

A study lab: Claude works with Salesforce data without the Salesforce UI. A tool layer (`app/src/tools/registry.ts`) gives the model read tools and `propose_*` tools. Writes happen only after a human approves a proposal. See `README.md` and `docs/architecture.md`.

## Org rules (non-negotiable)

- Work only against the lab Developer Edition org. Always pass an explicit `--target-org <alias>` to every `sf` command. Never rely on the CLI default org (`target-org` config). If the alias is unclear, stop and ask.
- Never run anything against production or a customer or employer org. The runtime has a fail-closed guard (`app/src/salesforce/client.ts`, `assertSafeOrg`). Do not weaken it, and never set `HAL_ALLOW_PRODUCTION=true`.
- Two aliases are used:
  - the admin alias (scripts default to the author's alias; pass your own) for deploys, data loads and ground-truth queries
  - `HalIntegration` (least-privilege integration user, JWT) for everything the AI does
- Do not commit secrets: `certs/`, `.env`, `app/.data/`, `evals/raw/` and `mcp.headless.json` are gitignored. Never print access tokens.
- No real people, companies, org IDs, record IDs, usernames or instance URLs in committed files. Live-check output is redacted to 3-character key prefixes (`app/scripts/live-checks.ts`, `redactIds`).

## Naming

- All metadata uses the `Hal` (Apex classes: `HalCaseResolutionService`) or `Hal_` (objects, fields, flows, permission sets, templates, groups: `Hal_Action_Audit__c`, `Hal_Escalate_Case`) prefix.
- Synthetic records carry `Hal_Synthetic_Key__c` (`HAL-ACC-nn`, `HAL-CASE-nn`, ...). Loads are upserts on that key.

## Apex

- `sourceApiVersion` is 67.0. Apex at v67+ runs in **user mode** by default (experiment log F3). Be explicit: `WITH USER_MODE` / `WITH SYSTEM_MODE`, `AccessLevel.SYSTEM_MODE` for test data.
- Run Apex tests with `RunSpecifiedTests` and only this project's test classes. Never `RunLocalTests` or `RunAllTestsInOrg` against the shared org.
- Test as a least-privilege user with the real license where possible. Unit tests with a full-license stand-in missed F10.
- Under USER_MODE, `Variable does not exist: tmpVar1` can be an FLS problem (F4c). Check field access before rewriting the query.
- In Flows, a handled fault path commits earlier writes (F10). Write steps in `Hal_Escalate_Case` have no fault connector on purpose.

## The model never gets write tools

- Every tool in `TOOLS` has `writesSalesforce: false`. Do not add a tool that writes to Salesforce, approves, or executes a proposal. `SEC-NOWRITE` in the live checks enforces this.
- Changes go through `propose_*` tools -> proposal store -> human approval (`npm run approve`, or the web app's approve endpoint) -> `ProposalExecutor`.
- New write paths need: an allow-listed schema (`.strict()`), live picklist validation, a stale check, an idempotency key, and an audit row.
- Queries use the structured builder (`app/src/salesforce/soql.ts`). Never accept raw SOQL from the model.
- Customer-written text goes through `sanitizeRecord` / `wrapUntrusted`.

## Record every failure

Every AI-assisted failure (wrong assumption, misleading error, broken test, eval bug) goes into `docs/ai-experiment-log.md` as a new `F<n>` row. Use the skill `.claude/skills/salesforce-ai-experiment-log/SKILL.md`. Do not delete or soften old rows. If an eval is changed after seeing results, log the change and the reason (F15).

## Commands

Run from the repo root unless noted. `<admin>` is your admin alias.

```bash
# Deploy + this project's Apex tests only (RunSpecifiedTests)
scripts/deploy.sh <admin>

# Apex tests only, no deploy
sf apex run test --target-org <admin> --tests HalCaseResolutionServiceTest --tests HalEscalationTaskActionTest --wait 30 --result-format human

# Reload / reset synthetic data (live checks mutate HAL-CASE-02/05/07/11)
node scripts/load-synthetic-data.mjs <admin>

# TypeScript unit tests and type check (from app/)
cd app && npm test && npm run typecheck

# Live functional + security checks (from app/)
HAL_SF_ORG=HalIntegration HAL_ADMIN_ORG=<admin> npx tsx scripts/live-checks.ts

# Agent evals (from app/)
HAL_SF_ORG=HalIntegration HAL_ADMIN_ORG=<admin> npx tsx scripts/run-evals.ts --runtime prompt-builder --repeat 3

# Classification benchmark (from app/)
npx tsx scripts/bench-classify.ts --arm prompt-builder

# MCP server smoke test (from app/)
npx tsx scripts/mcp-smoke.ts

# Approve or reject proposals (from app/)
npm run approve -- list pending
```

Slash commands: `/run-live-checks`, `/run-evals`. Subagent for reviews: `sf-security-reviewer`.

## Honesty rules for docs and results

- Cite an evidence file for every number. If it was not measured, say "not measured".
- Not verified (do not claim otherwise): the Claude Code headless runtime, direct Anthropic API calls, Salesforce Hosted MCP, Agentforce Knowledge grounding (0/6), and the UC8 web app until its results exist.

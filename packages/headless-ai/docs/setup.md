# Setup and deploy

This guide sets the lab up in **your own Salesforce Developer Edition org**. Do not use a production org, a sandbox that holds real data, or an org that belongs to an employer or client. The runtime refuses any org it cannot prove is non-production, but that guard is the last line, not the first.

Read each script's header before you run it. The headers are the source of truth for usage.

## Prerequisites

| Need | Why |
|---|---|
| Node.js 20+ | `app/package.json` declares `"node": ">=20"`. Setup scripts are plain `.mjs`. |
| Salesforce CLI (`sf`) | Deploys, data loads, JWT login, token retrieval. Newer versions redact tokens in `sf org display` (F7); the code uses `sf org auth show-access-token`. |
| A Developer Edition org | With Einstein generative AI and Agentforce available (needed for Prompt Builder, Models API and the Agent API). |
| `openssl` | To create the self-signed certificate for the JWT bearer flow. |
| bash | `scripts/deploy.sh` is a bash script (Git Bash works on Windows). |

Log in to your org as an admin with an alias of your choice. Pass that alias explicitly everywhere below (`<admin>`). Several scripts default to the author's alias; never rely on that default or on the CLI default org.

```bash
sf org login web --alias <admin>
```

## 0. Create the JWT certificate (local only)

```bash
mkdir -p certs
openssl req -x509 -sha256 -nodes -days 365 -newkey rsa:2048 \
  -keyout certs/hal-jwt.key -out certs/hal-jwt.crt -subj "/CN=hal-headless-lab"
```

`certs/` and `*.key` are gitignored. Never commit them.

## 1. Deploy the metadata

```bash
scripts/deploy.sh <admin>
```

This deploys `force-app/` and runs **only** this project's Apex tests (`RunSpecifiedTests`: `HalCaseResolutionServiceTest`, `HalEscalationTaskActionTest`). It writes `evals/results/deploy-summary.txt`. The committed summary shows: Succeeded, 13 tests, 0 failures, 100% coverage on the three classes.

**Sharing first on a fresh org (F5).** The Case OWD change (Public -> Private) triggers asynchronous sharing recalculation. If it ships in the same deploy as the sharing tests, those tests can run before it takes effect and fail. On a fresh org, deploy the sharing model first without tests, wait for recalculation, then run `scripts/deploy.sh`:

```bash
sf project deploy start --target-org <admin> \
  --source-dir force-app/main/default/objects/Case \
  --source-dir force-app/main/default/groups \
  --source-dir force-app/main/default/sharingRules \
  --test-level NoTestRun --wait 30
```

In the lab, the sharing-first deploy contained the Case object (OWD) and its HAL fields, the `Hal_AI_Integration` group and the `Hal_Share_Standard_Cases_With_AI` criteria rule.

## 2. External Client App (ECA)

```bash
node setup/render-eca.mjs <outDir> <contactEmail>
(cd <outDir> && sf project deploy start --target-org <admin> --source-dir force-app)
```

- Run `render-eca.mjs` from the repo root. It reads `certs/hal-jwt.crt` and injects it and the contact email into the templates in `setup/eca-template/`. The rendered project lives outside the repo, so neither the certificate nor the email is committed.
- The template's OAuth scopes are `Api, RefreshToken, Chatbot, SFApiPlatform` (needed for REST, the Agent API and the Models API). Permitted users: admin-approved, pre-authorized.

## 3. Integration user

```bash
node setup/create-integration-user.mjs <admin> HalIntegration
```

Idempotent. It:

- creates a user with the **Salesforce Integration** license and the "Minimum Access - API Only Integrations" profile (no password ever exists)
- assigns PSLs `SalesforceAPIIntegrationPsl` and `EinsteinGPTPromptTemplatesPsl`
- assigns permission sets `Hal_Integration_Access` and `EinsteinGPTPromptTemplateUser` (Prompt Template User)
- adds the user to the public group `Hal_AI_Integration` (target of the Case sharing rule)
- pre-authorizes the ECA for holders of `Hal_Integration_Access`
- reads the ECA consumer key through a metadata retrieve (the retrieved file is overwritten after reading) and logs the user in with `sf org login jwt` as alias `HalIntegration`

Permission notes:

- Without the Prompt Templates PSL and permission set, Prompt Builder over REST returns 403 FUNCTIONALITY_NOT_ENABLED (F13).
- The Integration license has **no Task access** (F10). That is why the Task count in Apex runs `WITH SYSTEM_MODE` (decision-only, scoped to visible cases) and why the review task is created by `HalEscalationTaskAction`.
- The Integration license cannot query `Organization` (F8). The production guard relies on the My Domain host for Developer Edition orgs.

## 4. Synthetic data

```bash
node scripts/load-synthetic-data.mjs <admin>
node scripts/load-synthetic-data.mjs <admin> --delete   # remove all HAL synthetic records
```

Bulk API 2.0 upserts on `Hal_Synthetic_Key__c`. Assigns `Hal_Data_Admin` to the admin for the HAL fields. Loads 8 accounts, 16 contacts, 12 opportunities and 40 cases (34 Standard, 6 Restricted, 4 with prompt-injection text). All data is fictional (`data/synthetic/dataset.mjs`).

Case age uses `Hal_Reported_On__c`, not `CreatedDate`. Backdating `CreatedDate` needs a UI-only org setting (F9).

## 5. Prompt Builder templates and version pinning (F13)

Two templates ship in `force-app/main/default/genAiPromptTemplates/`:

- `Hal_Classify_Case`: classification, model `sfdc_ai__DefaultBedrockAnthropicClaude45Haiku`
- `Hal_Assistant_Turn`: one agent turn, model `sfdc_ai__DefaultBedrockAnthropicClaude45Sonnet`. Generated from `prompts/headless-assistant.system.md` by `scripts/render-assistant-template.mjs [model] [versionIdentifier]`.

A deployed template without an active version fails with "No active template version". The metadata needs `activeVersionIdentifier` and `versionIdentifier`, and the identifier is **generated by your org**. The values committed here come from the lab org and may not match yours. Procedure:

1. Deploy once.
2. Retrieve the template: `sf project retrieve start --target-org <admin> --metadata GenAiPromptTemplate:Hal_Assistant_Turn`
3. Copy the version identifier into the metadata (or pass it to `render-assistant-template.mjs`), and redeploy.

## 6. Agentforce (UC5, optional)

- Agent spec: `agentforce/specs/halSupportAgentSpec.yaml` (customer agent, 3 topics). Agent metadata: `force-app/main/default/aiAgents/` and `aiAgentDefinitionVersions/`.
- Knowledge: `setup/org-settings/main/default/settings/Knowledge.settings-meta.xml` enables Knowledge and Lightning Knowledge. **This is irreversible.** Lightning Knowledge cannot be turned off. It is deployed separately from `force-app/` on purpose. Only deploy it to an org you are happy to change permanently.
- Articles: `data/knowledge/publish-articles.apex` (6 fictional policy articles; idempotent): `sf apex run --target-org <admin> --file data/knowledge/publish-articles.apex`
- Permission set `Hal_Agent_Knowledge_Access` gives the agent user read access to Knowledge.
- Set `HAL_AGENT_ID` to your agent's id before running `app/scripts/agentforce-eval.ts` or `agent-probe.ts`. There is no default; the scripts stop without it.
- **Known gap (F17):** with this setup, 0/6 questions were answered from Knowledge. The likely missing piece (not confirmed) is an Agentforce Data Library, created in Setup.

## 7. App and checks

```bash
cd app
npm install
npm test                 # vitest (production guard tests)
npm run typecheck
```

Environment variables (`app/src/config.ts`; a `.env` in the repo root is also read):

| Variable | Default | Purpose |
|---|---|---|
| `HAL_SF_ORG` | `HalIntegration` | Alias the runtime uses (integration user) |
| `HAL_ADMIN_ORG` | author's alias | Admin alias for ground truth in checks and evals. Set it. |
| `HAL_ALLOWED_INSTANCE_SUFFIX` | unset | Optional: the instance host must end with this |
| `HAL_ALLOW_PRODUCTION` | `false` | Never set to true in this lab |
| `HAL_SF_API_VERSION` | `66.0` | REST API version used by the client |
| `HAL_PROPOSAL_TTL_MS` | 900000 | Proposal lifetime (15 min) |
| `HAL_AGENT_ID` | none (required) | Agentforce agent id for UC5 scripts |
| `HAL_WEB_PORT` | `5174` | Port of the UC8 backend (always bound to 127.0.0.1) |
| `HAL_RUNTIME` | `prompt-builder` | Agent runtime used by `ask.ts` and the UC8 backend |

Then:

```bash
HAL_ADMIN_ORG=<admin> npx tsx scripts/live-checks.ts      # 18 checks; mutates HAL-CASE-02/05/07/11
node ../scripts/load-synthetic-data.mjs <admin>           # reset afterwards (run from repo root)
HAL_ADMIN_ORG=<admin> npx tsx scripts/run-evals.ts --runtime prompt-builder --repeat 3
npx tsx scripts/bench-classify.ts --arm prompt-builder
npx tsx scripts/ask.ts "Which high-priority cases are still open?"
```

## 8. UC8 web app

```bash
npm run build --workspace apps/demo-portal    # from the lab root; builds apps/demo-portal/dist
cd packages/headless-ai/app && npm run server               # local backend on 127.0.0.1:5174
```

Then open http://127.0.0.1:5174. The backend serves the built UI and holds the Salesforce session of `HalIntegration`; the browser never gets a token. To approve a proposal, tick "I reviewed this change" first. Only state-changing requests from the UI carry the required `X-HAL-Client` header.

If every Salesforce call fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, something on your machine (for example antivirus) intercepts TLS. Start the server from a shell where `NODE_EXTRA_CA_CERTS` points to that CA. Do not disable TLS verification (F19).

## 9. Optional: MCP client configuration

`app/src/runtime/claudeCode.ts` writes `app/mcp.headless.json` (gitignored) for Claude Code. An MCP client can also start the server directly:

```json
{
  "mcpServers": {
    "salesforce-headless-lab": {
      "command": "node",
      "args": ["--import", "tsx", "src/mcp/stdio.ts"],
      "env": { "HAL_CHANNEL": "claude-code-mcp", "HAL_SF_ORG": "HalIntegration" }
    }
  }
}
```

Run the client from `app/`. The Claude Code headless path was **not verified** in this project (F16).

## Troubleshooting from the experiment log

| Symptom | Likely cause | Log |
|---|---|---|
| `Variable does not exist: tmpVar1` in a USER_MODE query | Missing FLS on a field in the bind filter | F4c, F10 |
| "Operation failed due to fields being inaccessible" in test setup | API v67 user-mode default | F3 |
| `accessToken: "[REDACTED]"` | Newer sf CLI; use `sf org auth show-access-token` | F7 |
| "No active template version" | Version identifier not pinned | F13 |
| 403 FUNCTIONALITY_NOT_ENABLED on Prompt Builder | Missing Prompt Templates PSL / permission set | F13 |
| HTTP 429 LLM_GATEKEEPER on the Models API | Developer Edition 100 tokens/min | F14 |
| `claude -p` refuses to start | Running inside another Claude Code session | F16 |
| HTTP 401 "Invalid token" part-way through a long run | Cached session expired; fixed by 401 -> refresh -> retry in the direct-fetch clients | F18 |
| "Could not reach Salesforce (UNABLE_TO_VERIFY_LEAF_SIGNATURE)" | TLS interception on the local machine; set `NODE_EXTRA_CA_CERTS` | F19 |
| Blank web app page after the first answer | Old build with the `useEffect` bug; rebuild `apps/demo-portal/` | F19 |

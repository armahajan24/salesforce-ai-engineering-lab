# Integration patterns: Claude and Salesforce without the UI

Six ways to connect an AI assistant to Salesforce, compared on the same dimensions. Only some were built and measured in this lab.

## Labels

| Label | Meaning |
|---|---|
| **M** | Measured in this lab. Evidence file named in the cell. |
| **R** | From official Salesforce documentation, checked during the project, as of December 2026. Not tested here. |
| **E** | Estimate or design judgement. Not measured. |
| **NM** | Not measured. |

## The six patterns at a glance

| # | Pattern | Built here? | Verified here? |
|---|---|---|---|
| 1 | Claude -> Salesforce Hosted MCP | No | No. Researched only (needs per-user OAuth + PKCE in a browser). |
| 2 | Claude -> custom MCP / tool layer -> Salesforce APIs | **Yes** (this repo) | Tool layer: yes (18/18). With Claude via Prompt Builder as the model: yes (48/48). With Claude Code as the MCP client: no (F16). |
| 3 | External app -> Claude API -> Salesforce APIs | Code path exists (`anthropic` arm in `app/scripts/bench-classify.ts`) | No. No API key, never run. |
| 4 | External app -> Agentforce Agent API | Yes (`app/src/agentforce/agentApi.ts`) | API: yes. Knowledge grounding: 0/6 (F17). |
| 5 | Salesforce -> Prompt Builder | Yes (2 templates) | Yes (classification 28/28; agent turns 48/48). |
| 6 | Salesforce -> external Claude API (Named Credential / Apex callout) | No | No. |

## Measured numbers used below

| Number | Value | Evidence |
|---|---|---|
| Prompt Builder classification latency | p50 1,679 ms, p90 2,044 ms, max 8,736 ms (n=28) | `evals/results/classification-prompt-builder.json` |
| Prompt Builder agent task latency | p50 6,493 ms, p90 10,636 ms, max 22,641 ms (n=48, 2.2 model calls per task) | `evals/results/headless-eval-prompt-builder.repeat3.json` |
| Agent API message latency | median 3,204 ms (n=8) | `evals/results/agentforce-knowledge.json` |
| Agent API session start / end | medians ~0.47 s / ~0.41 s, computed from the 8 rows in the same file | `evals/results/agentforce-knowledge.json` |
| Models API Developer Edition limit | ~100 tokens per minute per user (HTTP 429, "key=tokens;minute;100") | `docs/ai-experiment-log.md` F14; `app/scripts/models-api-limit.ts` |
| Case context via one Composite call | 522 ms, 1 API call (single sample) | `evals/results/live-checks.json` (UC2) |
| Salesforce API calls per agent task | 3.5 | `evals/results/headless-eval-prompt-builder.repeat3.json` |

## Comparison table

| Dimension | 1. Hosted MCP | 2. Custom MCP / tool layer (this repo) | 3. App -> Claude API -> SF APIs | 4. App -> Agent API | 5. Prompt Builder | 6. SF -> external Claude API |
|---|---|---|---|---|---|---|
| **Authentication** | R: per-user OAuth authorization code + PKCE through an External Client App, scopes `mcp_api` + `refresh_token`. Activated in Setup > API Catalog > MCP Servers. | M: JWT bearer for a dedicated integration user via an External Client App (`setup/`). Token fetched from the sf CLI, held in memory. | E: Anthropic API key in the app, plus a Salesforce OAuth flow (JWT or per-user) for data calls. | R + M: JWT-format token from an External Client App, scopes `api`, `refresh_token`, `chatbot_api`, `sfap_api`. Worked with the integration user's ECA. | M: normal Salesforce OAuth token. User needs the Einstein Prompt Templates PSL and the Prompt Template User permission set (F13). | E: Named Credential + External Credential holding the Anthropic key. |
| **Authorization** | R: runs as the user, with CRUD, FLS and sharing. | M: integration user's CRUD/FLS/sharing + tool allow-lists + no write tools + human approval. | E: whatever the app enforces, plus the Salesforce identity it uses. Easy to over-grant. | R/E: agent topics and actions, plus the agent user's permissions. | M: runs as the calling user. | R/E: Apex at API v67+ runs in user mode by default; callout access via the credential's principal. |
| **Data security** | E: records go to whatever model the MCP client uses. | M/R: in the measured setup the model is Claude on Amazon Bedrock inside the Einstein Trust Layer. With Claude Code or the Anthropic API as the client, records would go to Anthropic (E). Customer text wrapped and flagged. | E: records leave Salesforce to the Anthropic API. | R: stays in the Salesforce / Trust Layer path. | R: Trust Layer. Claude models served via Amazon Bedrock. | E: records leave Salesforce in a callout. |
| **Licensing** | NM: GA per docs; edition and entitlement details not checked here. Developer Edition has its own endpoint path. | M: Salesforce Integration user license. It has **no Task access** (F10). | E: Anthropic API account plus Salesforce API access. | M: worked in a Developer Edition org with Agentforce. Production entitlements not checked. | M: Einstein Prompt Templates PSL on the user (F13). | E: Anthropic API account. |
| **Complexity** | E: low code, but per-user browser OAuth and server activation. | M: high. This repo is ~2,700 lines of TypeScript in `app/` plus Apex, Flow and permission metadata. 17 logged failures. | E: medium. You own the agent loop, auth and security. | E: medium. Agent setup is declarative; grounding setup failed here (F17). | E: low for single-shot tasks. Version pinning needed (F13). | E: medium. Apex callout, timeouts, governor limits. |
| **Latency** | NM | M: agent task p50 6.5 s with Prompt Builder as the model. Tool call alone: 522 ms for case context (n=1). | NM | M: message median 3.2 s; start ~0.47 s, end ~0.41 s. R: 120 s timeout. | M: classification p50 1.7 s; one agent turn is part of the 6.5 s task. | NM |
| **Cost** | NM | NM. Tokens and cost are not returned by the Prompt Builder REST response. | NM | NM | NM. Not returned by the API. | NM |
| **Scalability** | R: per-user identity scales with users. NM for throughput. | M: Models API DE limit ~100 tokens/min made it unusable for the agent loop; the 28 classification calls and the 48 agent tasks (about 2.2 Prompt Builder calls each) through Prompt Builder all completed with no rate-limit error. E: proposal store is single-host files. | E: bounded by Anthropic rate limits and your app. | R: HTTP 423 if requests in one session overlap; one question per session used here. | M: no 429 seen in this lab's volume. | E: Apex callout limits apply. |

## Pattern notes

### 1. Claude -> Salesforce Hosted MCP

- **What it is (R):** Salesforce runs the MCP server. Endpoint `https://api.salesforce.com/platform/mcp/v1/{server}`. Developer Edition uses `/v1/d/{mydomain}/develop/{server}`. Standard servers: `sobject-reads`, `sobject-mutations`, `sobject-deletes`, `sobject-all`, `data360`, `tableau-next`, `headless-360` (Beta). Custom servers expose invocable Apex (global types), Flows, Apex REST and agents.
- **When:** each user works with their own data and their own permissions. You want no server code.
- **When not:** you need a service identity, a human-approval gate on writes, or a curated tool surface smaller than "all sObject mutations".
- **This repo:** `HalCloseCaseAction` is `global` so it could be exposed through a custom Hosted MCP server. That was not done. Per-user OAuth + PKCE needs a browser sign-in, which was not automated.

### 2. Claude -> custom MCP / tool layer -> Salesforce APIs (this repo)

- **When:** you need a narrow, audited tool surface; writes must go through human approval; you want the same tools from several clients (MCP, CLI, web app).
- **When not:** you cannot maintain code. Every rule here is code you own and test.
- **Measured:** 18/18 live checks; 48/48 agent tasks; security 12/12 (`evals/results/`).
- **Not measured:** Claude Code as the MCP client (F16).

### 3. External app -> Claude API -> Salesforce APIs

- **When:** you already run an app and want Claude's native tool calling and Anthropic's model options.
- **When not:** data must stay inside the Salesforce trust boundary.
- **This repo:** the `anthropic` arm of `app/scripts/bench-classify.ts` and `@anthropic-ai/sdk` in `app/package.json`. Never run. No results.

### 4. External app -> Agentforce Agent API

- **Flow (R):** `POST https://api.salesforce.com/einstein/ai-agent/v1/agents/{id}/sessions`, then `/sessions/{id}/messages`, then `DELETE`. 120 s timeout. HTTP 423 if requests overlap.
- **When:** the agent and its actions live in Salesforce and an outside channel needs to talk to it.
- **When not:** you need grounding you cannot set up. Here, 0/6 Knowledge questions were answered from Knowledge (F17). The agent declined instead of inventing facts.

### 5. Salesforce -> Prompt Builder

- **Endpoint (R):** `POST /services/data/vXX/einstein/prompt-templates/{devName}/generations`.
- **When:** a fixed task with clear inputs (classification, summaries). Policy versioned with metadata.
- **When not:** you need tokens or cost per call from the API response (not returned). You need a large prompt on the raw Models API in Developer Edition (~100 tokens/min).
- **Measured:** classification 28/28, p50 1.7 s. Also used here as the model endpoint for the agent loop, by putting the tool catalog and the transcript into template inputs (`Hal_Assistant_Turn`).
- **Note (R):** Metadata Grounding is beta and needs Data 360. Not used here.

### 6. Salesforce -> external Claude API (Named Credential / Apex callout)

- **When:** a Salesforce process (Flow, trigger, Apex) needs a model that is not available through Einstein.
- **When not:** the Trust Layer path already offers the model you need.
- **This repo:** not built. All cells are estimates.

## How to choose (judgement, not measured)

1. Users acting on their own data, no custom code: start with Hosted MCP (1).
2. Service identity, curated tools, human approval on writes: custom tool layer (2).
3. A Salesforce-native agent for external channels: Agent API (4), but verify grounding first.
4. A fixed, single-shot task inside Salesforce: Prompt Builder (5).
5. Patterns 3 and 6 send data outside the Salesforce trust boundary. Decide that on purpose.

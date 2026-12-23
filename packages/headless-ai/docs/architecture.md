# Architecture

This page describes what is in the repo and how a request moves through it. Status labels follow the README: "verified" means a saved result in `evals/results/` shows it working in the lab org.

## Components

| Component | File(s) | Role | Status |
|---|---|---|---|
| Tool registry | `app/src/tools/registry.ts` | 7 tools. 3 read tools, 3 `propose_*` tools, 1 proposal status tool. Input validated with zod. Every tool has `writesSalesforce: false`. | Verified (live checks, evals) |
| Schema service | `app/src/salesforce/schema.ts` | Live `describe` as the integration user. Fields hidden by FLS never appear. Allow-list of readable objects: Account, Contact, Opportunity, Case. | Verified |
| SOQL builder | `app/src/salesforce/soql.ts` | Builds SOQL from a structured spec. Fields checked against describe, values typed and escaped, picklists validated, LIMIT capped at 50. | Verified (SEC-SOQL, R1) |
| Salesforce client | `app/src/salesforce/client.ts` | REST client. Fail-closed production guard, one re-auth on 401, per-request timeout, records every call for metrics. | Verified |
| Auth | `app/src/salesforce/auth.ts` | Gets a short-lived token from the sf CLI for the `HalIntegration` alias (JWT bearer). Token kept in memory only. | Verified |
| Untrusted content | `app/src/security/untrusted.ts` | Wraps customer text in `<untrusted_record_text>` and flags injection signals. | Verified (UC2, S2) |
| Proposal store | `app/src/proposals/store.ts` | File-backed store with TTL (15 min default), lock-file claim, local audit log (`audit.jsonl`). | Verified |
| Executor | `app/src/proposals/executor.ts` | Runs an approved proposal: stale check, then Composite `allOrNone` (audit + update), Flow, or Apex action. Not reachable from the model. | Verified (UC7b, UC3, UC4, UC4b, SEC-STALE, SEC-DUP) |
| Approval CLI | `app/src/cli/proposals.ts` | `npm run approve -- list / show / approve / reject / audit` | Used by the live checks through the executor |
| MCP server | `app/src/mcp/stdio.ts` | Exposes the same registry to any MCP client over stdio. | Smoke-tested; no saved result file |
| JSON agent loop | `app/src/runtime/jsonAgent.ts` | Agent loop for endpoints without native tool calling. One JSON object per turn: tool call or final answer. Max 8 steps. | Verified |
| Prompt Builder runtime | `app/src/runtime/modelsApi.ts` (`promptBuilderCompleter`) | Calls template `Hal_Assistant_Turn` (Claude Sonnet 4.5 on Bedrock) over REST. | Verified (48/48) |
| Models API runtime | `app/src/runtime/modelsApi.ts` (`modelsApiCompleter`) | Calls `chat-generations`. Developer Edition limit ~100 tokens/min (F14). | Too limited for the agent loop in DE |
| Claude Code runtime | `app/src/runtime/claudeCode.ts` | `claude -p` with only the lab MCP server, no built-in tools, no user settings. | **Not verified** (F16) |
| Agent API client | `app/src/agentforce/agentApi.ts` | One session per question: start, message, end. | API verified; grounding 0/6 (F17) |
| Web backend (UC8) | `app/src/server/index.ts` | Local Express server on 127.0.0.1 for the React app. Holds the Salesforce session, runs the agent over the same registry, exposes approve/reject to the human. | Verified once per flow (`evals/results/uc8-web-app.json`) |
| React app (UC8) | `apps/demo-portal/` | React + TypeScript chat and approval UI. Talks only to the local backend. | Verified once per flow (same file) |
| Apex | `force-app/main/default/classes/` | `HalCloseCaseAction` (global invocable) -> `HalCaseResolutionService` (business rules, USER_MODE reads, idempotency, audit). `HalEscalationTaskAction` (authorize in user mode, narrow system-mode insert). | Verified (13 tests, live checks) |
| Flow | `force-app/main/default/flows/Hal_Escalate_Case.flow-meta.xml` | Autolaunched flow: validate, set Status=Escalated and Priority=High, create review task via Apex. No fault connectors on write steps. | Verified (UC3) |
| Audit object | `Hal_Action_Audit__c` | One row per action. `Idempotency_Key__c` is unique and required. | Verified |
| Security metadata | `permissionsets/`, `sharingRules/Case.sharingRules-meta.xml`, `objects/Case/Case.object-meta.xml` | Case OWD Private, criteria-based sharing rule for `Hal_Visibility__c = Standard`, no FLS on `Hal_Internal_Notes__c` for the integration user. | Verified (SEC-SHARE, SEC-FLS) |
| Prompt templates | `force-app/main/default/genAiPromptTemplates/` | `Hal_Assistant_Turn` (agent turn), `Hal_Classify_Case` (classification, Claude Haiku 4.5). | Verified |
| Agentforce agent | `force-app/main/default/aiAgents/`, `agentforce/specs/halSupportAgentSpec.yaml` | Customer agent, 3 topics, Knowledge action. | Created; grounding not achieved |

## Component diagram

```mermaid
flowchart TB
    subgraph Client["Clients"]
        CLI["ask.ts / run-evals.ts"]
        MCPC["Any MCP client<br/>(Claude Code: not verified)"]
        WEB["React app apps/demo-portal (UC8)"]
        SRV["Local backend<br/>app/src/server/index.ts<br/>127.0.0.1, holds SF session"]
    end

    subgraph Runtime["Agent runtimes"]
        PB["Prompt Builder completer<br/>Hal_Assistant_Turn"]
        MA["Models API completer"]
        CC["Claude Code headless<br/>(not verified)"]
        LOOP["JSON agent loop<br/>jsonAgent.ts"]
    end

    subgraph Tools["Tool layer (model-facing)"]
        REG["registry.ts<br/>read tools + propose_*"]
        SOQL["Structured SOQL builder"]
        SCH["Schema service (describe)"]
        UNT["Untrusted-content wrapper"]
        MCPS["MCP stdio server"]
    end

    subgraph Human["Human-only path"]
        STORE["Proposal store<br/>files + audit.jsonl"]
        APPROVE["Approval CLI / web approve endpoint"]
        EXEC["Executor"]
    end

    subgraph SF["Salesforce Developer Edition"]
        REST["REST: query, describe, sobjects"]
        COMP["Composite API"]
        FLOW["Flow: Hal_Escalate_Case"]
        APEX["Apex: HalCloseCaseAction"]
        AUD["Hal_Action_Audit__c"]
        EIN["Einstein: Prompt Builder,<br/>Models API, Agent API"]
    end

    CLI --> LOOP
    WEB -->|"/api, X-HAL-Client header"| SRV
    SRV --> LOOP
    SRV -->|"approve: checkbox + confirm:true"| APPROVE
    LOOP --> PB
    LOOP --> MA
    PB --> EIN
    MA --> EIN
    MCPC --> MCPS
    CC --> MCPS
    MCPS --> REG
    LOOP --> REG
    REG --> SOQL --> SCH
    REG --> UNT
    REG --> REST
    REG --> COMP
    REG -->|"propose_*"| STORE
    APPROVE --> EXEC
    STORE --> EXEC
    EXEC --> COMP
    EXEC --> FLOW
    EXEC --> APEX
    COMP --> AUD
    APEX --> AUD
```

## Sequence (a): query and summary path

Read path for "Which high-priority cases are open and were reported more than 7 days ago?" and "Summarize case X". The model never writes SOQL text.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Loop as Agent loop (jsonAgent.ts)
    participant Claude as Claude via Prompt Builder<br/>(Hal_Assistant_Turn)
    participant Tools as Tool layer (registry.ts)
    participant SF as Salesforce REST / Composite<br/>(as HalIntegration user)

    User->>Loop: question
    Loop->>Claude: POST /einstein/prompt-templates/Hal_Assistant_Turn/generations<br/>(tools catalog + conversation)
    Claude-->>Loop: {"type":"tool_call","tool":"query_records","input":{...}}
    Loop->>Tools: runTool("query_records", input)
    Tools->>Tools: zod validation, object allow-list
    Tools->>SF: GET /sobjects/Case/describe (cached)
    Tools->>Tools: build SOQL: check fields, type + escape values,<br/>validate picklists, cap LIMIT
    Tools->>SF: GET /query?q=SELECT ... WITH sharing + FLS of the user
    SF-->>Tools: records the user can see
    Tools->>Tools: wrap Subject/Description in untrusted_record_text tags
    Tools-->>Loop: {soql, totalSize, records}
    Loop->>Claude: conversation + tool_result block
    Claude-->>Loop: {"type":"final","answer":"..."}
    Loop-->>User: answer

    Note over Tools,SF: Summary path: get_case_context sends ONE Composite request<br/>(case, comments, history, open tasks, allOrNone=false).<br/>A permission error on the main query is surfaced, not mapped to "not found" (F10).
```

Measured: 2.2 model calls and 3.5 Salesforce API calls per task, p50 6.5 s per task (`evals/results/headless-eval-prompt-builder.repeat3.json`).

## Sequence (b): propose, approve, execute

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Claude as Claude
    participant Tools as Tool layer
    participant Store as Proposal store (local files)
    actor Approver as Human approver
    participant Exec as Executor
    participant SF as Salesforce

    User->>Claude: "Lower the priority of case X to Low"
    Claude->>Tools: propose_case_update(caseId, {Priority: "Low"}, rationale)
    Tools->>SF: describe (picklist check) + GET current values
    Tools->>Store: create proposal {changes, before, TTL 15 min}
    Tools-->>Claude: proposalId, diff, "does NOT change Salesforce"
    Claude-->>User: "Proposal (id) is pending approval"

    Approver->>Exec: approve proposal id (CLI or web endpoint, never a model tool)
    Exec->>Store: claimForExecution: lock file, pending -> executing
    Exec->>SF: GET record fields in "before" (stale check)
    alt record changed since proposal
        Exec->>Store: failed: STALE
    else record_update
        Exec->>SF: POST /composite allOrNone=true<br/>1. insert Hal_Action_Audit__c (unique Idempotency_Key__c)<br/>2. PATCH Case
        SF-->>Exec: both commit or both roll back
    else flow_escalation
        Exec->>SF: POST /actions/custom/flow/Hal_Escalate_Case
        Note over SF: Case update + review task (HalEscalationTaskAction).<br/>No fault connector: failure rolls back the case update.
        Exec->>SF: insert audit row (outcome)
    else apex_close_case
        Exec->>SF: POST /actions/custom/apex/HalCloseCaseAction<br/>(idempotencyKey = proposal id)
        Note over SF: USER_MODE case read, open high-priority task rule,<br/>internal comment, audit row in Apex
    end
    Exec->>Store: succeeded / failed + result, audit.jsonl
```

Verified by live checks UC7a, UC7b, SEC-DUP, SEC-STALE, UC3, UC4, UC4b (`evals/results/live-checks.json`).

## UC8 web app

The React + TypeScript app in `apps/demo-portal/` talks only to the local Express backend in `app/src/server/index.ts`. The backend binds to 127.0.0.1 (port 5174 by default) and serves the built UI from `web/dist`.

- **The backend holds the Salesforce session.** It uses the integration user's sf CLI session, like every other client here. The browser gets answers, tool traces and proposals, never a token.
- **Same tools, same rules.** Chat runs the agent loop (Prompt Builder by default) over the same tool registry as the MCP server and the evals.
- **Approval is deliberate.** The UI keeps Approve disabled until "I reviewed this change" is ticked, and the approve endpoint refuses any request without `confirm: true` (400). Approve and reject call the same executor as the CLI. The model cannot reach them.
- **Basic CSRF protection.** Every state-changing `/api` request needs an `X-HAL-Client` header, which a cross-site form or image cannot set (403 otherwise). JSON only, CSP, `nosniff`, no `x-powered-by`. This is not login: see `docs/known-limitations.md`.

Measured once per flow: 2/2 flows passed, 8/8 security checks as expected, wall time 52.9 s (assistant turn that created the change proposal; approval not included) and 10.4 s (query), single samples (`evals/results/uc8-web-app.json`).

## Trust boundaries

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted"]
        CT["Customer-written text<br/>(Subject, Description, comments)"]
        UQ["User prompt"]
    end
    subgraph ModelZone["Model zone: can read, can propose"]
        M["Claude"]
        T["Tool layer<br/>validation, allow-lists, wrapping"]
    end
    subgraph HumanZone["Human zone: can write"]
        A["Approver"]
        E["Executor"]
    end
    subgraph Platform["Salesforce enforces"]
        S["CRUD, FLS, sharing of the integration user,<br/>validation, Apex business rules"]
    end
    CT --> T
    UQ --> M
    M <--> T
    T -->|"reads"| S
    T -->|"proposals only"| A
    A --> E -->|"writes"| S
```

1. **Customer text -> model.** Treated as data. Wrapped and flagged (`untrusted.ts`). This is not a security boundary on its own. The code says so.
2. **Model -> tool layer.** Every input is schema-validated. Objects and update fields are allow-listed. SOQL is built, not passed through.
3. **Tool layer -> Salesforce.** Runs as the least-privilege integration user. Salesforce enforces CRUD, FLS and sharing. Restricted cases and the sensitive field are invisible.
4. **Model -> writes.** There is no path. Only a human action reaches the executor.
5. **Runtime -> org.** The production guard refuses any org it cannot prove is non-production (F8).
6. **Secrets.** Private key and tokens stay on the machine running the tool layer. The model and the browser never see them.

## Dev-time MCP vs runtime business MCP

These are two different things and this repo keeps them apart.

| | Dev-time MCP | Runtime business MCP |
|---|---|---|
| Purpose | Help a developer build: deploy, retrieve, run tests, inspect metadata | Let an AI assistant work with business data for end users |
| Who calls it | A coding assistant in the developer's IDE or terminal | An agent serving users or a backend |
| Identity | The developer's org login (often admin) | A least-privilege integration user, or the end user via OAuth |
| Examples (as of December 2026) | The Salesforce DX MCP server `@salesforce/mcp` reached end of life on 2026-11-02, replaced by the `forcedotcom/sf-skills` plugin marketplace for Claude Code | This repo's `app/src/mcp/stdio.ts`; Salesforce Hosted MCP servers (sobject-reads, sobject-mutations, custom servers) |
| Write access | Broad (metadata deploys) | None for the model in this repo; proposals + human approval |
| In this repo | The project was built with Claude Code and the sf CLI. No dev-time MCP server is configured here. | Custom MCP server, smoke-tested. Hosted MCP researched only. |

Do not point a dev-time tool with admin rights at a runtime use case. The admin identity would bypass the sharing and FLS checks this lab depends on.

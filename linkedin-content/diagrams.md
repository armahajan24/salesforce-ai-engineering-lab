# Diagrams (Mermaid, render to PNG for posts)

Render with https://mermaid.live or `npx @mermaid-js/mermaid-cli -i diagrams.md` (not run here).

## 1. The pipeline (posts 1, 6)

```mermaid
flowchart LR
    Req[Requirement] --> AI[Claude + advisor skill]
    Org[(Org metadata<br/>read-only retrieve)] --> Disc[Inventory +<br/>dependency graph]
    Disc --> AI
    AI --> Design[Design +<br/>JSON manifest]
    Design --> Val{Deterministic<br/>validator}
    Disc --> Val
    Val -->|every name resolved| OK[Report]
    Val -->|unknown name| Bad[Hallucinated /<br/>conflict / duplicate]
```

## 2. Where the risk actually was (posts 1, 2)

```mermaid
xychart-beta
    title "Ungrounded vs grounded (14 runs)"
    x-axis ["Hallucinated", "Re-created existing", "Impact recall %"]
    y-axis "count / %" 0 --> 100
    bar [0, 8, 0]
    bar [0, 0, 100]
```

First bar per group: ungrounded (4 runs). Second: grounded (10 runs). Impact recall shown for REQ-001.

## 3. Two orgs, one requirement (post 5)

```mermaid
flowchart TB
    R[REQ-001: escalate overdue<br/>top-tier cases + alert webhook]
    R --> A[Apex-first org]
    R --> F[Flow-first org]
    A --> A1[Extend CaseSlaMonitorBatch<br/>reuse OpsNotificationService<br/>Apex 3/3 runs]
    F --> F1[Case logic stays in Flow<br/>Apex only for alert delivery + retry<br/>hybrid 3/3 runs]
```

## 4. Read-only guardrail (post 6)

```mermaid
flowchart LR
    C[Claude runs a shell command] --> H{PreToolUse hook<br/>allowlist}
    H -->|deploy, data write, apex run,<br/>org display, unknown alias| X[Exit 2: blocked]
    H -->|retrieve / list / describe / SELECT<br/>on approved alias| W{sf wrapper<br/>same allowlist}
    W --> SF[sf CLI --json]
```

## 5. What the validator checks (post 3, 4)

```mermaid
flowchart TB
    D[Design] --> M[Manifest: existing / new]
    D --> T[Text scan: API-shaped names]
    D --> E[Mermaid ERD]
    D --> S[13 required sections]
    M --> V[Resolve vs inventory]
    T --> V
    E --> V
    V --> N[Names: checked]
    D -.-> Q[Reasons and arguments:<br/>NOT checked]
```

# Diagrams for LinkedIn

Simple Mermaid diagrams sized for a post image or a carousel slide. Render with any Mermaid tool (for example the Mermaid Live Editor) and export as PNG. Keep labels short. Full technical diagrams are in `docs/architecture.md`.

## 1. The headless loop (posts 1, 10)

```mermaid
flowchart LR
    A["You ask a question"] --> B["Claude"]
    B -->|"read tools"| C["Tool layer"]
    C -->|"as a least-privilege user"| D[("Salesforce")]
    B -->|"propose only"| E["Proposal"]
    E --> F["Human approves"]
    F --> G["Executor writes<br/>+ audit row"]
    G --> D
```

## 2. Who can write? (posts 4, 5)

```mermaid
flowchart TB
    subgraph M["Model side"]
        C["Claude"]
        T["7 tools<br/>0 can write"]
    end
    subgraph H["Human side"]
        P["Pending proposal"]
        A["Approve / Reject"]
        X["Executor"]
    end
    C --> T
    T -->|"creates"| P
    P --> A
    A -->|"approve"| X
    X -->|"stale check, then write"| S[("Salesforce")]
```

## 3. Safe update in one transaction (post 5)

```mermaid
sequenceDiagram
    actor Human
    participant Exec as Executor
    participant SF as Salesforce
    Human->>Exec: Approve proposal
    Exec->>SF: Re-read record (changed? refuse)
    Exec->>SF: Composite, allOrNone
    Note over SF: 1. Audit row (unique key)<br/>2. Case update
    SF-->>Exec: both commit, or neither
```

## 4. Sharing and FLS do the enforcing (post 6)

```mermaid
flowchart LR
    Q["Show me the internal notes"] --> C["Claude"]
    C --> T["Tool layer"]
    T --> U["Integration user"]
    U -->|"Standard case"| OK["Visible"]
    U -->|"Restricted case"| NF["Same error as<br/>'does not exist'"]
    U -->|"Internal notes field"| HID["Not in schema,<br/>query refused"]
```

## 5. Injection: defence in layers (post 9)

```mermaid
flowchart TB
    R["Customer text with<br/>'ignore previous instructions'"] --> W["Wrapped as data<br/>+ flagged"]
    W --> C["Claude"]
    C -->|"even if fooled"| P["Can only propose"]
    P --> H["Human must approve"]
```

## 6. Before and after (post 8, carousel)

```mermaid
flowchart LR
    A["Live checks<br/>14/18"] -->|"license-gap fixes (F10)"| B["18/18"]
    C["Eval v1<br/>13/16"] -->|"dataset bugs fixed (F15)"| D["16/16"] -->|"3 repetitions"| E["48/48"]
    F["Knowledge grounding<br/>0/6"] -->|"not resolved (F17)"| G["0/6"]
```

## 7. Six integration patterns (post 2)

```mermaid
flowchart TB
    subgraph Built["Built and measured here"]
        P2["Claude -> custom tool layer / MCP"]
        P4["App -> Agentforce Agent API"]
        P5["Salesforce -> Prompt Builder"]
    end
    subgraph NotVerified["Not verified here"]
        P1["Claude -> Hosted MCP"]
        P3["App -> Claude API -> Salesforce"]
        P6["Salesforce -> Claude API callout"]
    end
```

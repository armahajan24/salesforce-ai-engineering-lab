# Diagrams (render with any Mermaid renderer, export as PNG for posts)

## The edit loop

```mermaid
flowchart LR
  A[AI writes Apex] --> H{PostToolUse hook}
  H -->|analyzer: 0 findings| D[continue]
  H -->|SOQL in loop, line 9| F[findings back to the model]
  F --> A
  D --> V[check-only deploy + 200-record test]
  V -->|pass| OK[done]
```

## Prompts vs hooks

```mermaid
flowchart TB
  subgraph Prompt["Instruction ('please bulkify')"]
    P1[model may follow] --> P2[model may forget]
  end
  subgraph Hook["Hook (runs every time)"]
    H1[file written] --> H2[deterministic analyzer] --> H3[facts with line numbers]
  end
```

## Org guard

```mermaid
flowchart LR
  C[sf command] --> T{--target-org?}
  T -- missing --> B[blocked]
  T -- present --> L{in .sfai.json allowlist?}
  L -- no --> B
  L -- yes --> R[runs]
```

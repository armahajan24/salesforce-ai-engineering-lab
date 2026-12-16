# Architecture

## Components

```mermaid
flowchart LR
  subgraph CC[Claude Code session]
    M[Model] -->|Write / Edit| T[(SFDX files)]
    M -->|Bash: sf ...| SH[Shell]
    M -->|Skill| SK[sf-ai-toolkit skills x9]
    M -->|Agent| AG[scoped subagents x6]
  end
  subgraph PL[sf-ai-toolkit plugin]
    H1[PreToolUse Bash<br/>org-guard.js]
    H2[PostToolUse Write/Edit<br/>post-edit-scan.js]
    LIB[lib/: apex, lwc, flow,<br/>permissions, impact, preflight]
    CFG[.sfai.json<br/>allowedOrgs, thresholds]
  end
  SH -.intercepted.-> H1
  H1 --> CFG
  H1 -->|exit 2 + reason| M
  T -.after every write.-> H2
  H2 --> LIB
  H2 -->|exit 2 + findings| M
  SK -->|node bin/sfai-*.js| LIB
  OFF[[Official salesforce-development plugin<br/>generation, deploy, LSP, prod gates]] -.optional, side by side.- CC
  SH -->|allowed only| ORG[(Allowlisted org)]
```

## The edit loop (why hooks, not just skills)

A skill is advice the model may or may not follow. A hook runs every time. The toolkit
uses skills for *judgment* (design, patterns, review structure) and hooks for *facts*
(this file has SOQL in a loop at line 9).

```mermaid
sequenceDiagram
  participant M as Model
  participant CC as Claude Code
  participant H as post-edit-scan.js
  participant A as Apex analyzer
  M->>CC: Write TkService.cls
  CC->>CC: write file
  CC->>H: stdin {tool_name, tool_input.file_path, cwd}
  H->>A: analyzeApex(source)
  A-->>H: [HIGH soql-in-loop L9, HIGH dml-in-loop L11]
  H-->>CC: exit 2, stderr = findings + fixes
  CC-->>M: hook feedback (stderr)
  M->>CC: Edit TkService.cls (bulkified)
  CC->>H: stdin (again)
  H-->>CC: exit 0 (clean)
```

`PostToolUse` cannot undo a write; exit code 2 is a **feedback channel**. `PreToolUse` exit 2
**blocks** the tool call. Both hooks fail *open* on their own internal errors (a toolkit bug must
not brick the session) and fail *closed* on policy violations.

## Org guard decision

```mermaid
flowchart TD
  C[Bash command] --> P{contains sf / sfdx?}
  P -- no --> ALLOW[allow]
  P -- yes --> S[split on && ; pipes, tokenize each segment]
  S --> D{config set target-org?}
  D -- yes, blockDefaultOrgChange --> BLOCK[exit 2 + reason]
  D -- no --> O{org-touching topic?<br/>deploy, retrieve, apex, data, org open...}
  O -- yes, no --target-org --> BLOCK
  O --> A{target / dev hub in allowedOrgs?}
  A -- no --> BLOCK
  A -- yes --> L{RunLocalTests / RunAllTestsInOrg<br/>and blockRunAllTests?}
  L -- yes --> BLOCK
  L -- no --> ALLOW
```

## Analyzer design

- **No AST, no dependencies.** `apex-lexer.js` produces a *masked* copy of the source
  (comments and string contents blanked, offsets preserved), then brace matching finds loop
  bodies, methods and inline SOQL. A `for (... : [SELECT ...])` header is excluded from the loop
  body because a SOQL for-loop's query runs once.
- **One level of indirection:** a loop calling a same-class method that queries or does DML
  is reported as `*-in-loop-indirect` (MEDIUM). Cross-class call graphs are out of scope.
- **Findings** share one shape (`rule, severity, message, file, line, impact, recommendation`)
  across Apex, LWC, Flow and permission analyzers, so hooks, CLIs and CI all print the same thing.
- **Speed budget:** < 50 ms for a 2,000-line class (enforced by a test), so it fits in a hook.

## Benchmark pipeline

```mermaid
flowchart LR
  P[tasks/*/prompt.md] --> R1[claude -p baseline]
  P --> R2[claude -p --plugin-dir toolkit]
  R1 & R2 --> RAW[results/raw/*.jsonl<br/>stream JSON incl. usage, cost]
  R1 & R2 --> OUT[results/outputs/run/*.cls]
  OUT --> S1[analyzer counts]
  OUT --> S2[check-only deploy +<br/>hidden acceptance test]
  S1 & S2 --> SC[results/scores.json] --> SUM[results/summary.md]
```

Both arms: same prompt (stdin), model, tools (`Read, Write, Edit, Glob, Grep, Skill`, **no Bash**),
`--setting-sources project`, `--strict-mcp-config`, workspace in the OS temp dir (outside this
repo, so no `CLAUDE.md` leaks in). The only difference is `--plugin-dir`.

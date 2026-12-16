# Architecture

## The idea in one paragraph

You cannot measure how good a generated test suite is without knowing which bugs exist. So the
framework ships a small Salesforce app with **planted, catalogued defects** (`defects/manifest.json`),
builds a **correct version** and one **single-fault version per defect** from that manifest, runs
every generated suite against every version (in a real org for Apex and Flow, locally for LWC Jest),
and scores the suites only from those raw results.

## Components

```mermaid
flowchart LR
  subgraph Inputs
    APP[apps/order-pricing<br/>shipped app, 10 planted defects]
    MAN[defects/manifest.json<br/>buggy → fixed snippets]
    REQ[REQUIREMENTS.md<br/>the spec]
  end

  subgraph Generation["Test generation (headless claude -p)"]
    WS[Fresh workspace per run<br/>outside the repo, no manifest]
    A[A: generic prompt]
    B[B: + salesforce-testing skill]
    C[C: + 4 testing subagents]
  end

  subgraph Harness
    VAR[variants.mjs<br/>SHIPPED / FIXED / FIXED+Dn / mutants]
    APEX[Apex matrix<br/>deploy diff → run tests in org]
    JEST[Jest matrix<br/>default + strict stubs]
    STAT[Static baseline<br/>Code Analyzer, flow-lint]
  end

  subgraph Scoring
    SC[score.mjs<br/>detection, false alarms,<br/>mutation, assertions,<br/>groundedness, injection, cost]
    REP[RESULTS.md]
  end

  APP --> WS
  REQ --> WS
  WS --> A & B & C
  A & B & C -->|generated tests,<br/>FINDINGS.json, cost JSON| SC
  APP --> VAR
  MAN --> VAR
  VAR --> APEX & JEST
  A & B & C -->|tests| APEX & JEST
  APEX --> SC
  JEST --> SC
  APP --> STAT --> REP
  SC --> REP
```

## Detection rule

```mermaid
flowchart TD
  T[A generated test] --> F{Passes on FIXED?}
  F -- no --> FA[False alarm:<br/>contradicts the spec or broken]
  F -- yes --> V{Fails on FIXED + defect D?}
  V -- yes --> DET[Detects D]
  V -- no --> MISS[Does not detect D]
  T --> S{Passes on SHIPPED and fails on FIXED?}
  S -- yes --> EN[Enshrines the bug:<br/>asserts current behaviour]
```

Single-fault variants matter: with all ten defects present at once, a test can fail for the wrong
reason. Running against `FIXED + one defect` attributes every failure to exactly one defect.

## Apex/Flow run loop (real org)

```mermaid
sequenceDiagram
  participant H as run-matrix.mjs
  participant V as variants.mjs
  participant O as LinkedinOrg
  H->>V: materialize(variant)
  V-->>H: files
  H->>H: diff against .work/org-app-state.json
  H->>O: deploy only changed classes / flow
  H->>O: sf apex run test --class-names <every suite>
  O-->>H: per-method outcomes
  H->>H: write experiments/results/apex-matrix/<variant>.json
```

- Each run's test classes are renamed `TfG_<runId>_<Name>` so all runs live in the org side by side.
- Classes that do not compile are removed one failure at a time and recorded (`apex-compile.json`).
- Only Apex/Flow files that differ from what is in the org are deployed, so each variant costs one
  small deploy plus one test run.

## Conditions and what stays equal

| | A generic | B skills | C subagents |
|---|---|---|---|
| Prompt | `experiments/prompts/base-prompt.md` | same + 1 line "use the skill" | same + 1 line "delegate to subagents" |
| Domain knowledge | none | `salesforce-testing-checklist.md` as a project skill | same checklist split across 4 subagent prompts |
| Tools | Read, Write, Edit, Glob, Grep | + Skill | + Agent |
| Shell / MCP / user settings | none / none / none | none / none / none | none / none / none |
| Model, budget cap | same | same | same |

Only the delivery of the same knowledge differs between B and C. The skill and the subagent prompts
are generated from one file by `run-experiment.mjs`, so they cannot drift apart.

## Evaluations beyond unit tests

```mermaid
flowchart LR
  G[datasets/golden/*.json] -->|anonymous Apex| ORG[(LinkedinOrg)]
  QA[groundedness-qa.json] -->|claude -p, read-only tools| ANS[answers + citations] --> GQ[score-qa.mjs]
  SPEC[agentforce/specs/*.yaml] -->|sf agent test create/run| ORG
  ORG --> AR[agent results] --> CHK[check-responses.mjs<br/>deterministic vs LLM judge]
  CON[org-contract.test.mjs] -->|read-only SOQL| ORG
  E2E[e2e/tests/*.spec.mjs] -->|Playwright, user-provided session| ORG
```

## Repository map

| Path | What it is |
|---|---|
| `apps/order-pricing/` | The synthetic app as shipped (defects included) and its `REQUIREMENTS.md` |
| `defects/manifest.json` | Ground truth. Never given to a generator |
| `reference-tests/` | Oracle suites that validate the harness (not a condition) |
| `framework/lib` | Variant builder, sf CLI wrappers with the org guard |
| `framework/apex`, `framework/jest` | Variant matrices |
| `framework/mutation` | Deterministic mutant generator (JS and Apex) |
| `framework/scorer` | Assertion heuristics, scorer, report |
| `framework/flow-lint` | Zero-dependency Flow checks |
| `framework/jest-strict-stubs` | Contract-enforcing `lightning-combobox` stub |
| `framework/integration` | Read-only org contract tests |
| `experiments/` | Prompts, conditions, runner, raw runs, results |
| `evals/` | Golden, groundedness and Agentforce evaluators |
| `agentforce/` | Agent spec and test spec (separate SFDX project) |
| `e2e/` | Playwright spec and the `TF_Orders` app page |

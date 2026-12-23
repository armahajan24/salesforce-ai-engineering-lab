# Architecture

The advisor has three layers. Only the middle one uses a model. The other two are plain
Node scripts that give the same output every time for the same input.

```mermaid
flowchart LR
    subgraph Discovery["1. Discovery (deterministic, read-only)"]
        F[Fixture folder<br/>SFDX source] --> INV
        ORG[(Approved org<br/>read-only)] -->|sf project retrieve start<br/>sf org list metadata<br/>sf sobject describe<br/>Tooling API MetadataComponentDependency| SNAP[.org-snapshots/alias<br/>gitignored]
        SNAP --> INV[inventory.json<br/>dependencies.json<br/>inventory.md]
    end
    subgraph Design["2. Design (Claude)"]
        REQ[Requirement<br/>requirements/*.md] --> P[Prompt = skill + output contract<br/>+ requirement + inventory.md]
        INV --> P
        P --> C{{claude -p<br/>or isolated subagent}}
        C --> D[design.md<br/>13 sections + advisor-manifest]
    end
    subgraph Validation["3. Validation (deterministic)"]
        D --> V[validate-design.mjs]
        INV --> V
        V --> R[validation.json / .md<br/>hallucinations, conflicts,<br/>ERD check, impact recall,<br/>Flow-vs-Apex baseline]
        R --> S[summarize-runs.mjs<br/>experiments/RESULTS.md]
    end
```

## Read-only access model

```mermaid
sequenceDiagram
    participant U as User / Claude Code
    participant H as readonly-guard hook (PreToolUse)
    participant S as src/lib/sf.mjs
    participant P as readonly-policy.mjs
    participant O as Approved org
    U->>H: Bash: sf project deploy start --target-org X
    H->>P: checkShellCommand()
    P-->>H: denied (not on allowlist)
    H-->>U: exit 2, reason shown to Claude
    U->>S: node scripts/discover.mjs --target-org X
    S->>P: checkSfArgs(retrieve, X)
    P-->>S: allowed (read-only, X approved)
    S->>O: sf project retrieve start (into .org-snapshots/X/project)
    O-->>S: metadata source
```

Two enforcement points share one policy module, so they cannot drift apart:

| Layer | File | What it blocks |
|---|---|---|
| Claude Code hook | `.claude/hooks/readonly-guard.mjs` | any Bash call whose `sf` segment is not allowlisted or targets an unapproved/implicit org |
| Script wrapper | `src/lib/sf.mjs` | the same, for every `sf` call the project's own scripts make |
| Permission deny list | `.claude/settings.json` | deploy, data writes, apex run, org create/delete, config set, legacy sfdx (defence in depth) |

## Components

| Component | Purpose |
|---|---|
| `src/lib/inventory.mjs` | Parses SFDX source: objects, fields (type, picklist values, lookups), validation rules, Apex classes (sharing, extends/implements, methods, invocable, callouts), triggers, Flows (type, trigger, order, fields, Apex actions, subflows, elements), permission sets, named/external credentials, custom metadata records. Merges standard fields from `data/standard-schema.json`. |
| `src/lib/dependencies.mjs` | Static dependency graph (Apex->Apex/object/field/named credential, Flow->object/field/action/subflow, permission set->object/field/class, validation rule->field). Reverse lookups for impact analysis. Automation per object. |
| `src/lib/resolver.mjs` | Case-insensitive name lookup per component type, nearest-name suggestions, similarity for duplicate detection. |
| `src/lib/validate.mjs` | Manifest check (primary metric), text scan (heuristic), ERD check, required sections, impact recall. |
| `src/lib/flow-vs-apex.mjs` | Rule-based baseline (R1-R6) the AI's automation choice is compared with. |
| `scripts/advise.mjs` | Builds the prompt, isolates the run (temp workspace with only metadata source, no README/CLAUDE.md, no MCP servers, tools limited to Read/Grep/Glob or none), runs `claude -p --output-format json`, records usage and validates. `--prepare-only`/`--evaluate-only` support the subagent harness. |
| `.claude/skills/salesforce-architecture-advisor` | Method, hard rules, output contract and reference checklists. Used interactively and inlined by the headless runner. |
| `.claude/agents/*` | `metadata-discovery-agent` -> `solution-architect-agent` -> `design-validator-agent`. |
| `.claude/commands/*` | `/discover`, `/advise`, `/validate-design`, `/compare-fixtures`. |

## The manifest contract

Free text cannot be checked reliably, so every design ends with a JSON block that lists every
component it names and whether it claims the component already exists:

```json
{ "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" }
```

The validator resolves each `existing` claim against the inventory. Verdicts:

| Verdict | Meaning |
|---|---|
| VERIFIED | exists |
| HALLUCINATED | claimed to exist, not found (with "did you mean" and "exists in other fixture") |
| UNVERIFIABLE | standard object/field outside the describe snapshot |
| NEW_OK | new and no similar name exists |
| NEW_POSSIBLE_DUPLICATE | new, but a similar name exists on the same object/type |
| CONFLICT_ALREADY_EXISTS | declared new, but it already exists |
| NEW_ON_UNKNOWN_PARENT | new field/method on an object/class that neither exists nor is declared new |

A second, heuristic pass scans the prose for API-name-shaped tokens (`X__c`, `Object.Field`,
class-like names, backticked `Snake_Case` names) and reports those that are neither in the
inventory nor declared new. Mermaid `erDiagram` entities and `__c` attributes are checked separately.

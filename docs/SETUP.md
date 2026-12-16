# Setup and reproduction

## Prerequisites

| Tool | Version used | Needed for |
|---|---|---|
| Node.js | 23.6 (>= 20 works) | everything |
| Claude Code CLI | 2.1.90 | headless runs (`claude -p`) and interactive skills |
| Salesforce CLI `sf` | 2.159 | org discovery only (fixtures need nothing) |
| Code Analyzer plugin | 5.16 | optional: static check of fixture Apex/Flows |

No npm dependencies. Clone and run:

```bash
npm test                     # 27 unit tests, no org, no network
```

## 1. Discover a fixture (no org)

```bash
node scripts/discover.mjs --source fixtures/apex-heavy-org --out .tmp/apex
node scripts/discover.mjs --source fixtures/flow-heavy-org --out .tmp/flow
```

Each writes `inventory.json`, `dependencies.json`, `inventory.md` and `discovery-meta.json`.

## 2. Validate a design

```bash
node scripts/validate-design.mjs test/designs/apex-hallucinated.md --source fixtures/apex-heavy-org --other flow-heavy-org=fixtures/flow-heavy-org
node scripts/validate-design.mjs experiments/runs/r01-req001-apex-grounded/design.md --source fixtures/apex-heavy-org --fail-on-hallucination
```

`--fail-on-hallucination` exits 1 when any "existing" claim is not found, so it can gate CI.

## 3. Generate a design headlessly

The CLI must be logged in (`claude` then `/login`, or `claude setup-token`). Check with `claude auth status`.

```bash
node scripts/advise.mjs --requirement requirements/REQ-001-platinum-sla-escalation.md \
  --target fixtures/apex-heavy-org --mode grounded --run-id my-run-01 \
  --other flow-heavy-org=fixtures/flow-heavy-org --model sonnet
```

Output in `experiments/runs/my-run-01/`: `prompt.md`, `claude-stdout.json` (raw
`--output-format json`, with tokens, `total_cost_usd`, `duration_ms`), `design.md`, `validation.json/.md`, `run.json`.

`--mode ungrounded` gives the model only the requirement and a one-line org description, no metadata.

### Subagent harness (what the recorded results used)

When `claude -p` cannot authenticate (see EXPERIMENT-LOG entry 6), the same prompt can be run by an
isolated Claude Code subagent:

```bash
node scripts/advise.mjs ... --harness subagent --prepare-only --workspace-root <dir>   # writes PROMPT.md into an isolated workspace
# a subagent reads PROMPT.md, may Read/Grep/Glob only inside the workspace, and writes design.md
node scripts/advise.mjs ... --harness subagent --evaluate-only --usage '{"model":"...","total_tokens":N,"tool_uses":N,"duration_ms":N}'
```

The prompt text and its SHA-256 are identical between harnesses; isolation and usage reporting differ
(see KNOWN-LIMITATIONS).

## 4. Re-score and summarise

```bash
node scripts/reevaluate-all.mjs          # every run judged by the current validator
node scripts/summarize-runs.mjs          # experiments/RESULTS.md + results.json
node scripts/compare-fixtures.mjs REQ-001 --out experiments/COMPARISON-REQ-001.md
```

## 5. Discover your own org (read-only)

1. Use a Developer Edition org you own, with no customer data.
2. `sf org login web --alias my-dev-org` (you do this; the project never logs in for you).
3. `cp config/approved-orgs.example.json config/approved-orgs.json` and put your alias in it.
4. Optional: `node scripts/snapshot-standard-schema.mjs --target-org my-dev-org` (refreshes standard fields).
5. Write a manifest scoped to your requirement (see `manifest/org-discovery-req003.xml`), then:

```bash
node scripts/discover.mjs --target-org my-dev-org --manifest manifest/org-discovery-req003.xml --out .org-snapshots/my-dev-org
node scripts/compare-dependencies.mjs .org-snapshots/my-dev-org      # static parser vs Tooling API
node scripts/advise.mjs --requirement requirements/REQ-003-opportunity-follow-up.md --snapshot .org-snapshots/my-dev-org --mode grounded --run-id o-my-01
```

Org-derived output lands in `.org-snapshots/` and `experiments/runs-org/`, both gitignored.

## 6. Interactive use in Claude Code

Open the repo in Claude Code. The project hook and permission deny list load from `.claude/settings.json`.

- `/discover fixtures/flow-heavy-org`
- `/advise requirements/REQ-002-tier-sync-to-erp.md fixtures/flow-heavy-org`
- `/validate-design .tmp/design-current.md fixtures/flow-heavy-org`
- `/compare-fixtures REQ-001`

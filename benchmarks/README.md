# Benchmark: generic Claude Code vs Claude Code + sf-ai-toolkit

## Status

**Status: not run: standalone claude CLI not logged in.** No runs have been recorded, and no
cost, token or timing numbers exist yet. Reference solutions and the T3 starter have been scored
against the hidden tests (`results/reference-scores.json`) to show the tests can tell working code
from broken code. `run.js` refuses to start while `claude auth status` reports `loggedIn: false`.

## Question

On the same Salesforce tasks, with the same model and the same tools, does loading the
toolkit plugin change (a) whether the produced code actually works in an org, (b) how many
governor-limit / security defects it contains, and (c) tokens, cost and time?

## Tasks

| id | type | what the model must do | hidden acceptance test (never shown to the model) |
|---|---|---|---|
| T1 | generate | Opportunity → Closed Won trigger: one Task + Account Rating 'Hot', no duplicates | 200-opportunity bulk update across 10 shared accounts; re-update does not duplicate; accountless opp |
| T2 | generate | `@AuraEnabled` contact search controller, user mode, input from browser | 60 contacts: limit 50, ordering, case-insensitive prefix; null/blank; quote-injection string |
| T3 | fix | make a defective service production-ready, same behaviour | 200 cases in one transaction; case without account |

Prompts: `tasks/*/prompt.md`. Starter code (T3): `tasks/T3-fix-escalation/starter/`.

**Hidden tests are proven fair before use:** `node benchmarks/score.js --reference --org <alias>`
ran the reference solutions (`tasks/*/reference/`) and the unfixed T3 starter on 2026-12-16:

| code | compiled | hidden tests | coverage |
|---|---|---|---|
| reference T1 | yes | 3/3 | 100% |
| reference T2 | yes | 4/4 | 100% |
| reference T3 | yes | 2/2 | 100% |
| **unfixed T3 starter** | yes | **0/2** (`Too many DML statements: 151`; `List has no rows for assignment`) | n/a |

Evidence: `results/reference-scores.json`, `results/validate/reference_*.json`, `results/validate/starter_T3.json`.

## Arms

Identical for both arms:

```
claude -p  (prompt on stdin)
  --model sonnet
  --output-format stream-json --verbose --include-hook-events
  --tools Read,Write,Edit,Glob,Grep,Skill        # no Bash: a run cannot reach any org
  --permission-mode acceptEdits
  --setting-sources project                      # no user settings/plugins/hooks/agents
  --strict-mcp-config                            # no MCP servers
  --no-session-persistence --max-budget-usd 3
cwd = fresh copy of benchmarks/template (+ starter) in the OS temp dir (no CLAUDE.md above it)
```

The toolkit arm adds exactly one flag: `--plugin-dir plugins/sf-ai-toolkit`.

`stream-json` is used instead of `--output-format json` because it carries the same final
`result` event (`total_cost_usd`, `duration_ms`, `num_turns`, `usage`) **plus** the init event
(proves which skills/agents/plugins were loaded) and hook events. `runs/*.json` copies the
final result fields; `raw/*.jsonl` is the complete stream.

Arm order alternates per repetition. The child process gets the parent environment minus
`CLAUDE*`/`ANTHROPIC*` variables, so it uses the CLI's own login.

## Scoring (deterministic, `score.js`)

1. **Files**: required trigger/class present, `-meta.xml` present.
2. **Analyzer**: sf-ai-toolkit findings (HIGH/MEDIUM/LOW) on the produced Apex. *Caveat: the
   toolkit arm had this analyzer in its loop, so this metric favours it by design.*
3. **Org**: `sf project deploy validate` (check-only) of the produced code + the hidden test,
   `RunSpecifiedTests` = hidden test + the run's own test classes, against the single allowlisted
   org in `.sfai.json`. Each command passes through the toolkit's org-guard policy first.
   Recorded: compiled, hidden tests passed/failed, own tests passed/failed, coverage.

No LLM judges any output.

## Reproduce

```bash
claude auth login                                    # the standalone CLI needs its own login
node benchmarks/run.js --dry-run                     # inspect the exact commands
node benchmarks/run.js --reps 4 --model sonnet       # 24 runs; resumable (skips finished runs)
node benchmarks/score.js --org <YourDevOrgAlias>     # alias must be in benchmarks/.sfai.json
node benchmarks/summarize.js                         # -> results/summary.md
node scripts/sanitize-evidence.js benchmarks/results # before committing
```

Budget guard: ≤ 30 runs total, `--max-budget-usd 3` per run.

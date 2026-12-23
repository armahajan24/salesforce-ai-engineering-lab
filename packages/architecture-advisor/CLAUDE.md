# salesforce-ai-architecture-advisor: project instructions

Architecture assistant for Salesforce built on Claude Code: read-only metadata discovery,
architecture design generation, and a deterministic validator that flags hallucinated components.

## Hard rules

- **Org access is read-only.** Only `sf project retrieve start`, `sf org list metadata`,
  `sf sobject describe/list` and `sf data query` (SELECT, optionally `--use-tooling-api`) are allowed,
  always with an explicit `--target-org` listed in `config/approved-orgs.json` (gitignored).
  `.claude/hooks/readonly-guard.mjs` enforces this for every Bash call; `src/lib/sf.mjs` enforces it
  for every script. Never deploy, write data, run anonymous Apex, create scratch orgs or change the CLI default org.
- Never commit anything under `.org-snapshots/` or `experiments/runs-org/` (org-derived; gitignored).
- Never put credentials, org IDs, usernames, employer or client names in repo content.
- Never fabricate results. Every number in `docs/ACTUAL-RESULTS.md` and `experiments/RESULTS.md` must come
  from a file under `experiments/`. Estimates are labelled as estimates.

## Layout

- `src/lib/`: inventory parser, dependency graph, read-only policy, resolver, validator, Flow-vs-Apex baseline.
- `scripts/`: CLIs (`discover`, `validate-design`, `advise`, `reevaluate-all`, `summarize-runs`,
  `compare-fixtures`, `compare-dependencies`, `snapshot-standard-schema`).
- `fixtures/apex-heavy-org`, `fixtures/flow-heavy-org`: synthetic SFDX metadata. Their READMEs describe
  what exists; do not copy them into advisor prompts (the runner excludes them on purpose).
- `requirements/`: business requirements with machine-readable front matter.
- `.claude/skills/salesforce-architecture-advisor/`: the method and output contract. The headless runner
  inlines these files, so a change here changes every future run; record it in `docs/EXPERIMENT-LOG.md`.
- `experiments/runs/`: one folder per run (prompt, design, validation, usage). Never edit a design by hand.

## Commands

- `npm test`: all unit tests (no org, no network).
- `/discover`, `/advise`, `/validate-design`, `/compare-fixtures`: see `.claude/commands/`.
- Subagents: `metadata-discovery-agent` -> `solution-architect-agent` -> `design-validator-agent`.

## Coding conventions

- Node >= 20, ES modules, zero runtime dependencies, `node:test` for tests.
- Deterministic output: sorted keys, no timestamps inside inventories.

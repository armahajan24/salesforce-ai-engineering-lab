# CLAUDE.md: salesforce-ai-engineering-toolkit

Instructions for Claude Code sessions working **on this repository** (not for users of the plugin).

## What this repo is

A Claude Code plugin marketplace with one plugin, `sf-ai-toolkit` (`plugins/sf-ai-toolkit/`), plus
its tests, real-org validation evidence, benchmarks and docs. Public, MIT, personal project.

## Hard rules

- **Never fabricate results.** Every number in docs must trace to a committed file
  (`benchmarks/results/*`, `validation/evidence/*`, test output). Label estimates as estimates.
- **Orgs:** only the alias listed in `validation/*/.sfai.json` / `benchmarks/.sfai.json`
  (`allowedOrgs`). Always pass `--target-org` explicitly; never change the CLI default org; no
  scratch orgs; run Apex tests only with `--test-level RunSpecifiedTests` naming our own `Tk*`
  test classes. Prefix every deployed component with `Tk` / `TK_`. Never modify components
  this repo did not create. The org is shared with other projects.
- **Privacy:** synthetic data only (`TK ...` names, `example.com` emails). Run
  `node scripts/sanitize-evidence.js <dir>` on any CLI/benchmark output before committing.
  `tests/privacy` fails the build on Ids, emails, org URLs, home paths, or terms from the
  git-ignored `.privacy-denylist.txt` (or the path in `SFAI_PRIVACY_DENYLIST`); only `.privacy-denylist.example.txt` is committed. Never put employer or client names in this repo.
- **`sf` exit codes are unreliable on this machine** (exit 1 on success); read `--json` output.
- Do not push or create the GitHub repo without the owner's explicit approval.

## Layout

- `plugins/sf-ai-toolkit/lib/`: analyzers (pure functions, zero deps). `core.js` = finding shape,
  severities, suppressions. One `*-rules.js` per analyzer, each exporting a `RULES` table.
- `plugins/sf-ai-toolkit/hooks/`: thin stdin/stdout wrappers around `lib/`. Fail open on
  internal errors, fail closed (exit 2) on policy violations.
- `plugins/sf-ai-toolkit/bin/`: CLIs (`sfai-scan`, `sfai-impact`, `sfai-preflight`, `flow-check`).
- `tests/`: `node --test`. Fixtures use inline `expect: rule-id` markers; tests demand an exact
  match. Every rule in a `RULES` table must have a fixture (enforced).

## Workflow

```bash
npm test                         # all regression tests (must stay green)
npm run validate:plugin          # claude plugin validate (marketplace + plugin)
node scripts/gen-rules-doc.js    # after adding/changing rules
node benchmarks/run.js --dry-run # show benchmark commands
```

When adding a rule: add it to the `RULES` table, implement it, add positive + negative fixture
lines with `expect:` markers, run `npm test`, regenerate `docs/ANALYZER-RULES.md`, and add an
entry to `docs/AI-EXPERIMENT-LOG.md` if anything failed along the way.

`claude plugin validate` in Claude Code 2.1.90 rejects some manifest keys newer docs allow
(`displayName`, marketplace-root `description`); keep manifests to the older schema.

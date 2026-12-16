# CLAUDE.md

Guidance for Claude Code (and humans) working in this repository.

## What this repo is

A measurement harness for AI-generated Salesforce tests. `apps/order-pricing` is a synthetic app
with **deliberately planted defects**. Do not "fix" them in `apps/`: the defects are the point.
The fixes live only as snippets in `defects/manifest.json`.

## Hard rules

- Only org alias `LinkedinOrg` (or your own org with `TF_ALLOW_OTHER_ORG=1`). Always pass
  `--target-org`. Never change the CLI default org. No scratch orgs, no Dev Hub.
- Prefix every deployed component `TF_` (metadata) or `Tf` (Apex/LWC). Never modify or delete
  components you did not create; the org is shared.
- Run Apex tests only with `--test-level RunSpecifiedTests` and this project's class names.
- Synthetic data only, tagged `TF_Synthetic__c = true`.
- Never fabricate results. Every number in docs must come from `experiments/results/` and be
  reproducible with `npm run score`. If something was not measured, say so.
- Never give `defects/manifest.json` (or anything that reveals it) to a test-generation run.
- Do not push or create GitHub repos without the owner's approval. Any GitHub repo for this project
  must be **private** (`gh repo create ... --private`). Never create a public repo.
- Never put anything about orgs other than `LinkedinOrg` in files or commits (names, domains, org
  ids, usernames, e-mails). Run `npm run privacy` before every commit; it also reads a git-ignored
  `.privacy-denylist` of private terms that must never be written into the repo itself.

## Commands

| Task | Command |
|---|---|
| Unit tests + stub tests + self-check (no org) | `npm test` |
| Validate the defect manifest | `npm run validate:manifest` |
| Generate mutants | `npm run mutants` |
| Prepare, deploy and run Apex suites on all variants | `npm run apex:prepare && npm run apex:deploy && npm run apex:matrix` |
| Jest matrix (+ mutants) | `node framework/jest/run-matrix.mjs --mutants` |
| Generation runs | `node experiments/run-experiment.mjs --runs A1,B1,C1` |
| Score and regenerate RESULTS.md | `npm run score` |
| Org contract tests | `TF_ORG_TESTS=1 npm run test:org` |

Result files are cached per variant; pass `--force` after adding runs.
The Apex harness work dir must live outside the repo (the sf CLI ignores git-ignored paths);
the Jest work dir must live inside it (see `docs/experiment-log.md` #1 and #2).

## Conventions

- Node ESM (`.mjs`), no dependencies beyond `@salesforce/sfdx-lwc-jest` and `@playwright/test`.
- Apex: `with sharing`, `Assert` class with messages, bulk tests with 200 records.
- New experiment failures go into `docs/experiment-log.md` with all nine columns.

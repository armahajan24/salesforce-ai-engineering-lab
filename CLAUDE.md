# Salesforce AI Engineering Lab: project instructions

- **Orgs:** only the aliases in `.sfai.json`. Pass `--target-org` in every `sf` command. Never change the CLI default org. Never deploy to production.
- **Data:** synthetic only. No employer, client or personal data. Run `npm run privacy` before a commit.
- **Results:** never edit files in `packages/*/**/results`, `packages/*/validation` or `results/` by hand. Do not report a blocked run as a result.
- **Paid runs:** state the maximum cost and wait for approval before any `claude -p` experiment.
- **Isolation:** when generating tests or code for an experiment, do not read `packages/testing-framework/defects`, `reference-tests`, or `packages/engineering-toolkit/benchmarks/**/acceptance`.
- **Writes:** no AI tool may write to Salesforce or approve a proposal. Add new writes as a proposal kind in `packages/headless-ai/app/src/proposals`.

## Where things are

- `packages/shared`: sf runner, configuration, privacy scan. Use these; do not add a second copy.
- `packages/engineering-toolkit/plugins/sf-ai-toolkit`: must stay self-contained, because Claude Code copies only this folder on install.
- `salesforce/`: the flagship app, prefix `Srm` / `SRM_`. Keep it correct; its defects live in the testing framework.
- Package-specific rules are in each package's `CLAUDE.md`.

## Before you finish

`npm test`, `npm run scan -- salesforce/force-app`, `npm run design:check`. Log failures in `docs/research/EXPERIMENT-LOG.md`.

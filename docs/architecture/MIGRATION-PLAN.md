# Migration record

What was planned, what happened, and where they differ. This document was completed during the migration, not entirely before it.

## Sources

| Repository | Now in | History |
|---|---|---|
| salesforce-ai-engineering-toolkit (`90f0225`) | `packages/engineering-toolkit` | Kept |
| salesforce-ai-testing-framework (`61cfa53`) | `packages/testing-framework` | Kept |
| salesforce-headless-ai-lab (`af15128`) | `packages/headless-ai`, `apps/demo-portal` | Kept |
| salesforce-ai-architecture-advisor (`99a1999`) | `packages/architecture-advisor` | Kept |

None of them was changed, archived or deleted.

## Duplicates and what replaced them

| Duplicate | Where | Now |
|---|---|---|
| Parsing `sf` commands | Toolkit guard, advisor policy; each missed cases the other caught | One quote-aware parser in the plugin |
| Running the sf CLI | Testing, advisor | `packages/shared/src/sf-cli.mjs` |
| Privacy scan | Toolkit, testing | `packages/shared/src/privacy-scan.mjs`, now with history |
| Flow fault-path rule | Toolkit, testing | Testing uses the toolkit's result |
| Impact analysis | Toolkit (text), advisor (graph) | Combined; each finding says which method found it |
| Marketplace manifest, CI, lock files | Each repository | One each |

## Boundaries that must hold

1. Historical results are read-only. CI re-scores them and fails on any difference.
2. Conditions A, B and C of the testing experiment keep their prompts, tools and budget. The toolkit is a new condition, D.
3. Defect manifests and acceptance tests are never copied into a generation workspace.
4. The model's tools cannot write or approve.

## Risks and what happened

| Risk | Outcome |
|---|---|
| Moved files change published results | It happened: three Jest result files changed because of a path in a stack trace. The path scrubber was fixed; 24 of 24 files are identical again. |
| Merged parser blocks valid commands | Not seen. Both old test suites pass against it. |
| Private terms in old commits | Scan of the full history found none. |
| A Windows-only merge breaks on Linux | See CI on the repository. |
| New tools change old evals | Avoided with the opt-in domain. |

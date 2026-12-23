# Testing

| Layer | Command | Needs | Catches |
|---|---|---|---|
| Local regression | `npm test` | Node | Regressions in every package |
| Seeded defects | `npm run defects` | Node | Checks that no longer catch anything |
| Mutation | `npm run mutation` | Node | Component tests without real assertions |
| Org validation | `npm run test:org` | Dev org | Compile errors, governor limits, sharing, field access |
| Seeded defects with Apex | `npm run defects -- --org` | Dev org, about 4 minutes | Business rules and idempotency |
| Runtime | `npm run demo -- --org --chat` | Dev org, integration user | Approval, audit, injection handling |
| Claude comparison | [Pending](../research/PENDING-EXPERIMENTS.md) | Signed-in CLI, budget | Whether skills, subagents or the toolkit help |

## Seeded defects in the flagship

Each defect is applied alone in the offline layers. Org runs carry up to three, at most one per Apex test class, and a failure
counts only through the class that covers the changed component. All runs in the org are check-only.

| Layer | Caught |
|---|---|
| Static analysis | 4/10 |
| Component tests | 2/10 |
| Apex tests | 8/10 |
| Together | 10/10 |

**Read this carefully:** one author wrote the app, the tests and the defects, and one defect (SOQL injection through
`queryWithBinds`) was first missed by static analysis; the rule was then extended. The result shows that the checks are
alive. It says nothing about AI-written tests. That is what the testing framework's own experiment is for.

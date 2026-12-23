---
description: Design a Salesforce change for a requirement against a fixture or an approved org snapshot, then validate it
argument-hint: <requirement-file> <fixtures/<name> | .org-snapshots/<alias>>
---

Requirement: $1
Metadata: $2

1. If `$2` is a fixture folder, run `node scripts/discover.mjs --source $2 --out .tmp/discover-current`.
   If it is an org snapshot folder, use its existing `inventory.md`. Never call the org directly.
2. Read the inventory (`inventory.md`) and the requirement file.
3. Use the `salesforce-architecture-advisor` skill to write the design to `.tmp/design-current.md`,
   following its output contract exactly (all 13 sections and the `advisor-manifest` block).
4. Validate: `node scripts/validate-design.mjs .tmp/design-current.md --source $2` (or `--inventory`/`--dependencies` for a snapshot).
5. Fix every HALLUCINATED, CONFLICT_ALREADY_EXISTS and NEW_ON_UNKNOWN_PARENT finding, re-run the validator,
   and show the final design with the validator's summary table. State any finding you chose not to fix and why.

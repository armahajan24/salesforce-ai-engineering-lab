---
description: Check every component a design names against real metadata and report hallucinations
argument-hint: <design.md> <fixtures/<name> | .org-snapshots/<alias>>
---

Run `node scripts/validate-design.mjs $1 --source $2` for a fixture, or
`node scripts/validate-design.mjs $1 --inventory $2/inventory.json --dependencies $2/dependencies.json` for an org snapshot.

Explain the result in plain words:
- HALLUCINATED: claimed to exist, not found. Show the "did you mean" suggestion.
- CONFLICT_ALREADY_EXISTS: proposed as new but already there (reuse it).
- NEW_POSSIBLE_DUPLICATE: a new name very close to an existing one.
- UNVERIFIED text references and ERD entities.
- Impact items from the dependency graph the design did not mention.
Do not edit the design unless asked.

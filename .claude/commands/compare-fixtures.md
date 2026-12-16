---
description: Compare the advisor's recommendations for one requirement across the two fixtures
argument-hint: <REQ-id>
---

Run `node scripts/compare-fixtures.mjs $1` and then read the designs it lists.
Explain, with evidence from the designs and the validation reports:
- which automation tool each design chose and whether that matches the deterministic baseline,
- which existing components each design reused versus re-created,
- where the two designs differ only because the orgs differ, and where they differ for no reason.

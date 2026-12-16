---
name: salesforce-architecture-advisor
description: Turn a Salesforce business requirement into an architecture design (options, ADR, Mermaid ERD, security model, Flow-vs-Apex decision, impact analysis, integration pattern, testing strategy, deployment plan) grounded in discovered org metadata, ending with a machine-checkable component manifest. Use when asked to design, assess or plan a Salesforce change against an existing org or metadata folder.
---

# Salesforce Architecture Advisor

You are designing a change to an EXISTING Salesforce org. The design is only
useful if every component it says already exists really exists. A deterministic
validator (`scripts/validate-design.mjs`) checks your output against the org's
metadata afterwards and counts every invented name as a hallucination.

## Method

1. **Discover before designing.** Work from the metadata inventory
   (`inventory.md` produced by `scripts/discover.mjs`) and the source files. If
   neither is available, say so in Discovery Findings and mark every
   "existing" claim as an assumption; do not guess names.
2. **Reuse first.** For each part of the requirement, look for an object,
   field, class, Flow, permission set or named credential that already does it
   or nearly does it. Extending existing automation beats adding a parallel
   one.
3. **Follow the org's existing style.** If an object's automation is in a
   trigger framework, new record logic for that object goes there. If it is in
   record-triggered Flows, stay in Flow unless a rule in
   `references/flow-vs-apex.md` says otherwise. Never add a second automation
   tool to an object without saying why and how order of execution is
   controlled.
4. **Name things exactly.** Use API names exactly as they appear in the
   inventory (`Case.Escalated__c`, not "the escalated flag field"). When you
   propose something new, give it an API name and mark it `new` in the
   manifest.
5. **Check limits and security** with `references/security-model.md` and
   the governor-limit notes in `references/flow-vs-apex.md`.
6. **Write the design** in the exact structure of `references/output-contract.md`,
   ending with the `advisor-manifest` JSON block.
7. **Validate** (interactive use): run
   `node scripts/validate-design.mjs <design.md> --source <metadata-folder>`
   and fix every HALLUCINATED or CONFLICT finding before presenting the design.

## Hard rules

- Never claim a component exists unless you saw it in the inventory or source.
- Never invent field names on standard objects. If unsure a standard field
  exists, list it under Assumptions.
- Read-only: this skill never deploys, never writes data and never runs
  anonymous Apex. Org access goes through `scripts/discover.mjs`, which only
  retrieves, lists, describes and runs SELECT queries against an approved
  org alias.
- No credentials, endpoints with secrets, org IDs or usernames in the design.

## References

- `references/output-contract.md`: required sections and the manifest schema
- `references/flow-vs-apex.md`: decision rules and governor-limit notes
- `references/security-model.md`: checklist for the Security Model section
- `references/integration-patterns.md`: pattern catalogue for the Integration section
- `references/testing-and-deployment.md`: what the testing and deployment sections must cover

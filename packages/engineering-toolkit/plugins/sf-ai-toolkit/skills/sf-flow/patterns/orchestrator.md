# Trigger → Orchestrator → Subflow

The default target architecture for any after-save Flow with more than one
responsibility.

```
Record-Triggered Flow (Case_After_Save)
        ↓
Entry Conditions (on start.filters)
        ↓
Orchestrator (Decision: which scenario(s) apply)
        ↓
Reusable Subflows (Case_Handle_Escalation, Case_Notify_Owner, ...)
        ↓
Business Logic (lives inside each subflow, not the orchestrator)
```

## Rules

1. The record-triggered Flow itself contains: entry filters, at most one Decision to
   branch by scenario, and Subflow calls. No `recordUpdates`/`recordCreates`/
   `recordLookups` of business data directly in the trigger Flow — those live in
   subflows. (A single, obviously-trivial exception, e.g. one field bump used by
   nothing else, is fine — don't force a subflow for one line of logic. See
   "no overengineering" below.)
2. Each subflow has one responsibility, one clear name describing that
   responsibility (see [naming.md](../rules/naming.md)), and explicit input/output
   variables (see [subflow.md](subflow.md)).
3. If subflows share sequencing dependencies (B needs A's output), call them in
   order from the orchestrator and pass A's output variables into B — don't nest a
   subflow call inside another subflow unless that nested subflow is *also*
   independently reusable elsewhere.

## When NOT to use this pattern

Don't force orchestrator/subflow decomposition onto a Flow with a single
responsibility and a handful of elements — e.g. "update one related record when a
picklist changes" doesn't need a Subflow layer. Rule of thumb from
`flow_rules.prefer_subflows` in `flow-config.yaml`: consider decomposition once a
Flow does more than one distinct business responsibility, or exceeds
`flow_rules.max_elements` (default 40), or the same logic block appears in more than
one Flow (→ extract as [subflow.md](subflow.md) instead of copy-pasting). Otherwise
leave it as a single Flow — three similar elements is better than a premature
subflow.

## Migrating an existing monolithic Flow

See [../examples/refactor-flow.md](../examples/refactor-flow.md) for the full
procedure. Summary: identify each distinct responsibility inside the existing Flow,
extract each into a subflow with explicit inputs/outputs, replace the extracted
elements in the original Flow with a single Subflow call, and verify with the
regression test matrix in [../testing/regression-testing.md](../testing/regression-testing.md)
that behavior didn't change.

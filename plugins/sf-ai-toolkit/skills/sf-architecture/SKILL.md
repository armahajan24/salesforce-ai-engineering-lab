---
name: sf-architecture
description: Salesforce solution architecture decisions - declarative vs code (Flow vs Apex), sync vs async (Queueable, Batch, Platform Events, CDC), data model and large data volumes, integration patterns (REST, Named Credentials, Platform Events, CDC), org strategy, Well-Architected trade-offs, Architecture Decision Records. Use for "how should I design", "Flow or Apex", "should this be async", "data model for", "integration pattern", "write an ADR".
---

# Salesforce architecture

Produce decisions, not essays. Every recommendation names the trade-off it accepts.

## Decision guides

**Flow vs Apex**
| Choose Flow when | Choose Apex when |
|---|---|
| Same-record field updates (before-save Flow) | Complex logic, many branches, reusable services |
| Simple related-record creation, admin-owned | > ~40 Flow elements or nested loops |
| Screen-guided processes | Callouts with retries, heavy collections, LDV |
| Low change risk, declarative team | Needs unit tests with precise assertions |

Never mix Flow and Apex triggers on the same object/event without documenting the order.

**Sync vs async**: Queueable (chaining, callouts, < 50 jobs/transaction) · Batch (LDV,
> 50k rows) · Schedulable (time-based) · Platform Events (decoupling, retries, cross-system)
· `@future` (legacy only).

**Integration**: Named Credential + External Credential for auth; Platform Events / CDC for
outbound events; Bulk API 2.0 for volume; idempotency keys (External Id upserts) always.

**Data model**: lookup vs master-detail (sharing, cascade delete, roll-ups); skinny design
for LDV (selective filters on indexed fields, avoid data skew > 10k children per parent).

## Before recommending

1. Grep the repo for existing patterns (trigger framework, selectors, event usage) and
   follow them unless there is a stated reason to change.
2. Run `sfai-impact` on anything you propose to change
   (`node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-impact.js" Account.Field__c`).
3. State the org assumptions (edition, licences, limits) you are relying on.

## ADR template

```
# ADR-<n>: <decision>
Status: proposed | accepted | superseded
Context: <forces, constraints, limits involved>
Decision: <what we will do>
Alternatives considered: <option → why not>
Consequences: <+ / - , governor limits, security, operability, cost>
Validation: <how we will know it works: test, metric, review>
```

The official `salesforce-code-quality` plugin ships a Well-Architected review
(`platform-architecture-analyze` skill / `architecture-review` agent). If it is installed,
use it for a framework-scored review; use this skill for design choices.

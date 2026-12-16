---
name: sf-flow
description: Create, refactor, review and test Salesforce Flows (*.flow-meta.xml) with native Flow design patterns, backed by a zero-dependency Flow analyzer (DML/Get in loops, missing fault paths, recursion risk, before-save cross-object DML, hardcoded Ids, unused resources). Use for "create a record-triggered Flow", "review this Flow", "refactor X.flow-meta.xml", "is this Flow bulk-safe", before-save/after-save, subflow or orchestrator patterns.
---

# Salesforce Flow

Ported from the author's `salesforce-flow-skill` (MIT) and wired into this plugin's
analyzer and hooks. Every Flow file you write or edit is analyzed automatically by the
PostToolUse hook; findings come back to you as hook feedback. Fix them before reporting.

> If Salesforce's official `salesforce-development` plugin is installed, use its
> `automation-flow-generate` skill to *scaffold* a Flow, then use this skill to
> *review and harden* it. Do not duplicate scaffolding here.

## 0. Classify the request first

| Mode | Trigger examples |
|---|---|
| **CREATE** | "create a Flow for...", new requirement, no existing Flow named |
| **REFACTOR** | "refactor X.flow-meta.xml", "apply the orchestrator pattern to X" |
| **REVIEW** | "review this Flow", "check X before I deploy" (read-only: never edit files, say so) |
| **TEST** | "what should I test for this Flow?" |
| **DEBUG / OPTIMIZE** | "why does this Flow fail/loop/time out?" |

## 1. Configuration

Team rules live in `.claude/flow-config.yaml` at the repo root (example:
[templates/flow-config.example.yaml](templates/flow-config.example.yaml)). Defaults:
max 40 elements, fault paths recommended, warn on DML/Get inside loops, max 8 decision
branches. Team overrides always win.

## 2. Ground rules

- Confirm `sfdx-project.json` exists and find the flows folder from `packageDirectories`.
- **Never invent metadata.** Grep `objects/`, `classes/`, `flows/` before referencing any
  object, field, record type, Apex action, subflow or custom notification. If it does not
  exist, say it must be created first.
- Smallest diff that achieves the goal; never reformat unrelated XML.

## 3. Workflow (all modes)

1. **Understand**: summarise trigger, entry criteria, elements, DML, queries, subflows.
2. **Design**: pick a pattern (table below). Do not over-decompose a 5-element Flow.
3. **Analyze**: `node "${CLAUDE_PLUGIN_ROOT}/bin/flow-check.js" path/to/X.flow-meta.xml`
   (add `--json` for machine output). Treat its loop/fault/unused findings as ground truth;
   use judgment for architecture calls. The detailed checklist is
   [rules/anti-patterns.md](rules/anti-patterns.md).
4. **Change** (CREATE/REFACTOR only), then re-run the analyzer and compare scores.
5. **Validate**: [testing/cli-validation.md](testing/cli-validation.md). A check-only
   `sf project deploy validate ... --target-org <alias>` is the only proof the XML is valid.
6. **Report** which validation steps actually ran. Never claim a deploy you did not run.

Mode walkthroughs: [examples/create-flow.md](examples/create-flow.md),
[examples/refactor-flow.md](examples/refactor-flow.md), [examples/review-flow.md](examples/review-flow.md),
tests: [testing/flow-testing.md](testing/flow-testing.md), [testing/regression-testing.md](testing/regression-testing.md).

## 4. Patterns

| Pattern | File |
|---|---|
| Record-triggered basics | [patterns/record-triggered.md](patterns/record-triggered.md) |
| Before-save (same-record field updates) | [patterns/before-save.md](patterns/before-save.md) |
| After-save (related records, actions) | [patterns/after-save.md](patterns/after-save.md) |
| Trigger → orchestrator → subflow | [patterns/orchestrator.md](patterns/orchestrator.md) |
| Reusable subflows | [patterns/subflow.md](patterns/subflow.md) |
| Bulkification (Get / Loop / Assign / one DML) | [patterns/bulkification.md](patterns/bulkification.md) |
| Recursion protection ($Record__Prior) | [patterns/recursion.md](patterns/recursion.md) |
| Fault handling | [patterns/error-handling.md](patterns/error-handling.md) |

Naming: [rules/naming.md](rules/naming.md). Metadata conventions: [rules/metadata.md](rules/metadata.md).

## 5. Report format

```
FLOW REVIEW  <name>  (<trigger type>)
Analyzer score: <before> -> <after>
Findings: <severity> <finding> (most severe first, real findings only)
Validation run: analyzer ✓ | deploy validate ✓/skipped(reason) | tests ✓/skipped(reason)
Risk: LOW | MEDIUM | HIGH
```

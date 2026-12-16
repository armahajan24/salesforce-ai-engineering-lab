# REFACTOR Mode — Procedure

Triggered by requests like "Refactor Account_After_Save.flow-meta.xml" or
"Refactor this Flow using Trigger → Orchestrator → Subflow pattern."

```
Parse
↓
Diagram (current behavior)
↓
Find anti-patterns (analyzer + judgment)
↓
Capture expected existing behavior (regression test matrix)
↓
Refactor
↓
Static analysis
↓
Metadata validation
↓
Salesforce validation
↓
Regression tests
```

## 1. Parse and diagram before touching anything

Read the target `.flow-meta.xml` fully. Build the element graph per
[../rules/metadata.md](../rules/metadata.md) and render the current-behavior summary
(`SKILL.md` §4 step 1). Identify explicitly: inputs, outputs, entry conditions, side
effects, every DML element, every query, async/callout paths, subflows called, Apex
actions called, external calls. Show this to the user before proposing changes —
it's both a sanity check on your read and the baseline for the regression matrix.

## 2. Find anti-patterns

Run `node "${CLAUDE_PLUGIN_ROOT}/bin/flow-check.js" <file>` and layer
your own judgment-based findings on top (duplicated logic across files, naming,
over/under-decomposition) per [../rules/anti-patterns.md](../rules/anti-patterns.md).

## 3. Capture expected existing behavior

Build the regression test matrix from
[../testing/regression-testing.md](../testing/regression-testing.md) against the
**current** metadata. If Flow Tests are supported, author them now, against the
current file, and confirm they pass before changing anything — that's your safety
net.

## 4. Plan the transformation (internally, then show it)

Show a before/after diagram, e.g.:

```
CURRENT                          PROPOSED
Case Trigger                     Case Trigger
   ↓                                ↓
Get Account                      Case Orchestrator
   ↓                               ├── Update Account Subflow
Decision                           └── Create Followup Task Subflow
   ↓
Update Account
   ↓
Create Task
```

State explicitly what changes and, just as importantly, what does **not**
change (business logic, output). Never silently fold in a behavior change — if
fixing an anti-pattern would change an edge case's outcome (e.g. adding a
recursion guard means a second update in the same transaction now does nothing
where it previously ran twice), call that out as an intentional, flagged behavior
change, not a side effect to gloss over.

## 5. Apply the refactor

Smallest diff that achieves the plan. Preserve API names other files/automations
reference (grep first — see [../rules/metadata.md](../rules/metadata.md)) unless
the user asked for a rename. Extract subflows per
[../patterns/subflow.md](../patterns/subflow.md) with explicit input/output
contracts.

## 6. Validate

Same three layers as CREATE mode step 6, plus: re-run the regression test matrix
from step 3 against the **new** metadata and confirm every row still matches
(except intentionally-flagged changes).

## 7. Review your own diff

`git diff -- <changed files>` — confirm the diff only touches what you intended.
Reformatting unrelated elements or reordering XML nodes produces a noisy diff that
makes the actual change hard to review; avoid it.

## 8. Report

CREATE/REFACTOR format from `SKILL.md` §7, plus the regression-matrix result
("all N scenarios preserved" or naming any that intentionally changed).

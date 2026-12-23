# Testing Strategy for Flows

Prefer native Salesforce testing over custom frameworks, layered cheapest-and-
fastest first:

1. **Static analysis** (local, no org, no deploy) — `bin/flow-check.js` (plugin root).
   Catches structural anti-patterns instantly. Always run this first; it's free.
2. **Metadata/XML validation** (local, no org) — is the XML well-formed, does it
   reference resources that exist in this repo (objects/fields/subflows/Apex
   classes), does it parse as a valid Flow shape. Part of the analyzer's job; see
   [cli-validation.md](cli-validation.md) for the deploy-validate layer on top.
3. **`sf project deploy validate`** (needs an authenticated org, no data changes) —
   Salesforce's own metadata validator: confirms the Flow compiles, all referenced
   fields/objects/permissions/Apex actually exist in that org, and (if configured)
   runs any associated Apex tests. This is the strongest signal short of a real
   deploy — always run it when an org is available before calling a change "done."
4. **Flow Tests** (`.flowtest-meta.xml`, Winter '24+) — Salesforce's native
   declarative testing for Flows: define starting record state, run the interview,
   assert on record field values, element outcomes (which Decision branch taken,
   which loop iterations ran), and asserted DML. Prefer these over Apex tests for
   asserting Flow *behavior* (branch taken, fields set) because they're declarative
   and run in the same tool the Flow was built in.
   - Create one `<FlowName>.flowtest-meta.xml` per required scenario from the test
     matrix (see [regression-testing.md](regression-testing.md)), named
     `<FlowName>_<Scenario>`.
   - Run with `sf flow test run` if the CLI plugin is available in this environment
     (verify with `sf flow test run --help`; if the command isn't present, Flow
     Tests can still be authored and run from Setup → Flow → the Flow's "Test"
     tab, and validated on deploy — say so rather than assuming CLI support).
5. **Apex tests** — only needed when the Flow is invoked *from* Apex (`Flow.Interview`
   or an invocable), or when asserting side effects Flow Tests can't reach (e.g.
   an outbound message, a queued async Apex job, a platform event handled by Apex).
   Don't write an Apex test class just to re-prove what a Flow Test already covers.
6. **Bulk/limits testing** — assert 200-record behavior specifically. A Flow Test
   scenario or an Apex test that inserts/updates 200 records and asserts no
   `LimitException` and correct per-record outcomes is the way to prove
   bulkification, not just static analysis (which flags the *pattern*, not
   the actual limit math).

## What "done" requires

Never report a Flow change as complete having only run step 1. At minimum: static
analysis clean (or findings explicitly accepted/explained) + step 3 if an org is
available. Steps 4–6 are expected for CREATE and REFACTOR of any non-trivial Flow;
say explicitly in the report which of 1–6 actually ran and which were skipped and
why (e.g. "no org authenticated — steps 3–6 skipped, static analysis only").

# Flow Anti-Pattern Rule Library

Severity scale, used consistently across REVIEW output and the analyzer:

| Severity | Meaning |
|---|---|
| **CRITICAL** | Will break in production at scale or is actively broken (governor-limit-guaranteed failure, invalid reference) |
| **HIGH** | Likely to break under real load/production data (bulk DML/SOQL in loop, unguarded recursion) |
| **MEDIUM** | Correctness/maintainability risk that isn't guaranteed to fail today (missing fault path, duplicate query) |
| **LOW** | Cleanliness/maintainability (unused resource, missing description) |
| **INFO** | Worth noting, not a defect (naming suggestion, architecture opinion) |

Each rule below states: what it detects, why it matters, the fix, and whether the
static analyzer (`analyzer/`) can detect it mechanically.

| Rule | Severity | Analyzer? |
|---|---|---|
| DML (`recordCreates`/`recordUpdates`/`recordDeletes`) inside a loop | HIGH | ✅ |
| `recordLookups` (Get Records) inside a loop | HIGH | ✅ |
| Nested loops (loop body contains another loop) | MEDIUM | ✅ |
| Duplicate `recordLookups` (same object+filters, unused result of the first) | MEDIUM | ✅ (same-object heuristic) |
| Duplicate DML on the same object where one collection update would do | MEDIUM | ✅ (same-object heuristic) |
| Unnecessary Assignment (assigns a value never read again) | LOW | partial |
| Unused variable/constant/formula (declared, never referenced) | LOW | ✅ |
| Dead branch (Decision rule whose connector is unreachable / duplicate condition) | MEDIUM | ✗ (needs semantic eval) |
| Overly complex Decision (more branches than `max_decision_branches`) | MEDIUM | ✅ |
| Large monolithic Flow (more elements than `max_elements`, mixed responsibilities) | MEDIUM | ✅ (element count only; "mixed responsibilities" is judgment) |
| Hard-coded Salesforce Id (15/18-char Id literal in a formula/value) | HIGH | ✅ (regex) |
| Hard-coded environment value (URL/domain, sandbox-specific value) | MEDIUM | ✅ (regex, heuristic) |
| Missing `<description>` on Flow or elements | LOW | ✅ |
| Missing fault connector on DML/Action/Subflow element | MEDIUM | ✅ |
| Recursion risk (writes to `start.object` without a changed-field guard) | HIGH | ✅ (heuristic — see below) |
| Incorrect before-save usage (before-save Flow with cross-object DML/action/callout — invalid in Salesforce, would fail to save) | CRITICAL | ✅ |
| Unnecessary after-save Flow (after-save Flow whose every path only ever writes to `$Record` fields) | LOW | partial |
| Duplicated business logic (near-identical element sequence appears in 2+ Flows) | MEDIUM | ✗ (needs cross-file semantic diff — call out via judgment, not the analyzer) |
| Flow calling excessive subflows for trivial per-call logic | INFO | ✗ (judgment) |
| Poor naming (doesn't match `flow-config.yaml` naming conventions) | LOW | ✅ |

## Notes on analyzer heuristics

- **Recursion risk**: flags when `start.recordTriggerType` includes `Update` and a
  `recordUpdates` element's object matches `start.object`, and no filter/condition
  in `start.filters` or the first reachable Decision references
  `$Record__Prior`/a before-after comparison. This is a heuristic, not a guarantee —
  a Flow can still be recursion-safe via logic the analyzer can't see (e.g. a
  Process/Apex-side guard); treat it as "worth a human look," not an automatic
  blocker.
- **Duplicate `recordLookups`**: flags two `recordLookups` targeting the same
  `object` value anywhere in the file; it does not verify the filters are
  identical, so a false positive on legitimately different queries against the
  same object is possible — confirm before "fixing."
- **Dead branches / duplicated business logic**: intentionally left to human
  judgment (and to code review across files) rather than the analyzer, because they
  require semantic understanding the mechanical parser doesn't have. Don't claim
  the analyzer checked these.

## Output format for a finding

```
<SEVERITY>
<One-line statement of what and where>
Impact:
<one sentence: what breaks and under what condition>
Recommendation:
<one or two sentences: the concrete fix>
```

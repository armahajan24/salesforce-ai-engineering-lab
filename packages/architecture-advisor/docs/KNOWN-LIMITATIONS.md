# Known limitations

Grouped by what they affect. Each one is something observed or a direct consequence of how the code works.

## Experiment harness

1. **Recorded runs used the subagent harness, not `claude -p`.** The standalone CLI on the build machine
   was not logged in (`claude auth status` returned `loggedIn: false`), and the desktop session's own auth
   is not passed to child processes. The runner's `claude -p` path is implemented and was exercised up to
   the authentication error (`experiments/failed/f02-cli-not-logged-in`), but no design in the results came
   from it. Consequences:
   - **No dollar cost was recorded.** The subagent harness reports total tokens, tool-use count and
     duration only. Cost is reported as "not reported by harness", never estimated.
   - Token counts are the harness's single `total_tokens` number; there is no input/output/cache split.
   - Isolation is by instruction, not by flag: the subagent was told to use only Read/Grep/Glob inside its
     workspace (grounded) or only read PROMPT.md and write the design (ungrounded). The recorded tool-use
     counts are consistent with that (exactly 2 for every ungrounded run), but which files were read was
     not logged.
   - The subagent runs with Claude Code's own system prompt, which `claude -p` also has, but the two are not
     guaranteed identical.
2. **Small samples.** 14 runs in total, 2 or 3 per condition. Rates are reported per condition with run
   counts; they are not statistically significant and should not be read as model benchmarks.
3. **One model.** All recorded runs used Sonnet (`--model sonnet` alias, resolved by the harness).
4. **The ungrounded prompt tells the model to be cautious** ("mark a component existing only if you are
   confident"). That instruction is part of why ungrounded runs hallucinated so little; a prompt without it
   was not tested.

## Validator

5. **The manifest is self-reported.** A component named in the prose but left out of the manifest is only
   caught by the heuristic text scan. The scan found such omissions (e.g. new fields mentioned in prose,
   missing from the manifest).
6. **Text scan is heuristic.** It catches `X__c`, `Object.Field`, class-shaped names with known suffixes and
   backticked `Snake_Case` names. It misses class names without a known suffix, unbackticked flow names and
   anything described in words. Four classes of false positives were found and fixed after the first real
   runs (EXPERIMENT-LOG entries 8 and 9); others may remain.
7. **Mentions are not claims.** A component named only as a rejected alternative ("Option B would add
   `Case_Escalated__e`") is counted as an unverified mention even though the design never claims it exists.
8. **Existence only, not correctness.** The validator proves a referenced field exists; it does not check
   that the field's type fits the use, that a method signature matches the call, or that the design works.
   Reasoning errors (e.g. run r04 misquoting the baseline's rule scores) pass validation.
9. **Standard schema is a 30-object snapshot.** Standard fields of objects outside
   `data/standard-schema.json` are UNVERIFIABLE, not verified. Two requested objects
   (`AccountTeamMember`, `OpportunityTeamMember`) did not exist in the snapshot org.
10. **Impact recall uses a static graph** and only counts first-hop dependents of modified components plus
   automation on touched objects. It is a floor on what a reviewer should look at, not a full impact analysis.
   When a design modifies nothing existing, recall is "n/a".

## Discovery

11. **Apex is parsed with regular expressions.** Dynamic SOQL, `Type.forName`, string-built field names and
   managed-package references are invisible. On one real org the static Apex->Apex, trigger->class and
   Flow->field edges matched the Tooling API on all 41 comparable edges, but that is one small org.
12. **`MetadataComponentDependency`** returns at most 2,000 rows per query, does not cover every type, and
   names Flows by label-with-spaces and custom fields without their object (both handled by normalization).
13. **Org runs are a snapshot.** Sibling projects deploy to the same Developer Edition org; between the first
   metadata listing and the retrieve, the Apex class count went from 21 unmanaged to 27. Results describe the
   retrieve recorded in `.org-snapshots/<alias>/discovery-meta.json`, not the org today.
14. **Flow parsing covers common elements** (record operations, actions, subflows, `$Record` paths,
   `$Setup` references). Formula text, screen components and loops over collections are not followed for
   field references.

## Fixtures and baseline

15. **Fixtures are small and synthetic** (14 + 2 Apex classes, 1 + 6 Flows). They were written for this
   project, so the fixture author also wrote the requirements; a real org has far more noise.
16. **Fixture metadata was never deployed** (this project is read-only by design). Code Analyzer parsed all
   fixture Apex and Flows without errors and reported 29 + 4 rule violations (ApexDoc, CRUD, RunAs, etc.),
   but deployability is not proven.
17. **The Flow-vs-Apex baseline gives one label per requirement**, while designs decide per piece. See
   `docs/FLOW-VS-APEX.md`.
18. **Output contract v1 did not list `CustomPermission`** as a manifest type, so designs could not declare the
   custom permission most of them proposed; the validator supports it now, the contract change is not
   reflected in the recorded runs.

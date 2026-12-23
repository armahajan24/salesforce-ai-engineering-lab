# Carousel: "I planted 10 bugs in a Salesforce app. Here's what caught them."

All numbers measured; sources in experiments/results/RESULTS.md.

1. **Title.** I planted 10 bugs in a Salesforce app. Here's what caught them (so far).
2. **The app.** Apex services, an LWC table, a record-triggered Flow. 10 bugs: SOQL in a loop,
   missing sharing, missing FLS, SOQL injection, off-by-one, null input, HTTP 500 = success, Flow
   with no fault path, wrong combobox data shape, crash on an empty list.
3. **The rule.** A test "catches" a bug only if it passes on the fixed app and fails when that one
   bug is put back. (Diagram: diagrams/detection-rule.mmd)
4. **Static analysis.** Recommended rules: 1/10. All rules: 3/10. (Table from RESULTS §1)
5. **The scanner blind spot.** Same controller, `Database.query` → FLS violation flagged.
   `Database.queryWithBinds(SYSTEM_MODE)` → nothing.
6. **Jest stubs.** Wrong combobox shape: default stub → 1 of 5 tests fail. Strict stub → 5 of 5.
7. **Agentforce.** No knowledge source, 3 company questions: "couldn't retrieve", 3/3, two runs.
   Injection prompts refused 2/2. Topic assertion reports `"p"`, open issue.
8. **What broke along the way.** CLI skipping git-ignored folders. Jest mocks off in a temp dir. My
   own metric over-crediting the scanner (5/10 → 3/10).
9. **Next.** Generic Claude vs a Salesforce skill vs testing subagents, same budget. Repo link.

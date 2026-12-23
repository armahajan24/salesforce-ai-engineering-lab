# Video 1 (about 75 seconds): "10 planted bugs"

**Hook (0–5s).** On screen: the defect manifest. "I put ten bugs in this Salesforce app on purpose."

**Why (5–15s).** "If you want to know whether AI-written tests are any good, you need bugs you
already know about. Otherwise 'all tests pass' tells you nothing."

**How (15–35s).** Screen: `variants.mjs` output, then the org test run.
"The harness builds the fixed app and one version per bug. Every test suite runs against all of
them in a real org. A test catches a bug only if it passes on the fixed app and fails when that one
bug comes back."

**First result (35–55s).** Screen: RESULTS.md section 1.
"Before any AI: Code Analyzer with every rule on finds three of the ten. It misses FLS, SOQL
injection, the off-by-one and both LWC bugs."

**Twist (55–70s).** "And the FLS one is only missed because the code uses `queryWithBinds`. Switch
to `Database.query` and the scanner flags it."

**Close (70–75s).** "Next video: what Claude's tests catch. Repo's in the comments."

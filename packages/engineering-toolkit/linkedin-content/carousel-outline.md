# Carousel: "AI writes Apex fast. Here's what checks it." (9 slides)

1. **Title.** AI writes Apex fast. What checks it? / A Claude Code plugin with deterministic guard rails for Salesforce.
2. **The problem.** This compiles: `for (Account a : accts) { Integer n = [SELECT COUNT() ...]; update a; }`. The org disagrees: `System.LimitException: Too many SOQL queries: 101` (measured, 200-record test).
3. **Prompts vs hooks.** A prompt is a request. A hook runs every time. Skills = judgment; hooks = facts.
4. **The edit loop** (diagram: Write → hook → analyzer → findings → model fixes). About 0.3 ms of analysis, about 1 s per hook call on Windows (measured).
5. **What it checks.** SOQL/DML/callouts in loops (incl. one-level indirect), sharing, USER_MODE, SOQL injection, hardcoded Ids/secrets/endpoints, logic in triggers, tests without asserts, Agentforce action descriptions, LWC innerHTML/@api mutation, Flow loops/fault paths, risky permission sets.
6. **Org allowlist.** `.sfai.json` → blocks wrong org, missing `--target-org`, default-org changes, RunLocalTests on shared orgs.
7. **Honest comparison.** Code Analyzer (Recommended): 25/45 seeded defects. Toolkit: 45/45 *on fixtures written for it* (bias stated). Different jobs: edit loop vs CI gate.
8. **What broke while building it.** A regex that disabled the guard; `bulk` is reserved in Apex; Long Text Areas aren't filterable; Windows CRLF broke a test. All logged with evidence.
9. **Try it / reproduce.** `claude plugin marketplace add <repo>` · every number traceable to a file · benchmark status: not run yet, no estimates.

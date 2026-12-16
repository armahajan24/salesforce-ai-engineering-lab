# Video scripts

Two short scripts, 60-90 seconds each at a normal speaking pace (about 140-150 words per minute). Screen notes in brackets. Every number on screen must match the evidence file named next to it.

---

## Script 1: "Claude works in Salesforce. Salesforce never opens." (~80 s)

**[0-5 s] Terminal, no browser visible.**
I am going to work with Salesforce data for the next minute. I will not open Salesforce.

**[5-20 s] Run `npx tsx scripts/ask.ts "Which high-priority cases are still open and were reported more than 7 days ago?"`. Show the tool call line, then the table.**
I ask a question in plain English. Claude picks a tool, builds a structured query, and answers from live data. It never writes SOQL text. Fields and values are checked against the org first.

**[20-40 s] Ask it to lower a case's priority. Show "proposal created, pending approval".**
Now I ask for a change. Claude cannot make it. It has no write tool. It creates a proposal and tells me it is waiting for a human.

**[40-55 s] Run `npm run approve -- show <id>`, then `approve`. Show "succeeded".**
I approve it here. Only now does the code re-check the record and write the update and an audit row in one transaction.

**[55-75 s] Show `evals/results/headless-eval-prompt-builder.repeat3.md` summary line.**
I tested this on 16 tasks, three times. 48 out of 48 passed. Security tasks 12 out of 12. Median six and a half seconds per task. Synthetic data, one Developer Edition org.

**[75-85 s] Show README "verified / not verified" table.**
And here is what I could not verify yet. It is all in the repo.

Evidence: `evals/results/headless-eval-prompt-builder.repeat3.md`, `evals/results/live-checks.md`.

---

## Script 2: "Three bugs my unit tests could not catch" (~85 s)

**[0-8 s] Show `evals/results/deploy-summary.txt` (13 tests, 0 failures).**
My Apex tests passed. Then the first live run failed 4 of 18 checks. Here is why.

**[8-30 s] Show the F10 row in `docs/ai-experiment-log.md`.**
The AI integration user has the Salesforce Integration license. It has no access to Tasks. My unit tests used a full license, so they never saw it. One query failed with "Variable does not exist: tmpVar1". Nothing about permissions.

**[30-50 s] Show the Flow in the repo (`Hal_Escalate_Case.flow-meta.xml`), highlight the description about fault connectors.**
Worse, my escalation Flow updated the case, then failed on the task. The task step had a handled fault path. So the case update stayed. Half an escalation. In a Flow, a handled fault is a commit. I removed the fault connectors on write steps.

**[50-70 s] Show the F8 row and `app/src/salesforce/client.ts` `assertSafeOrg`.**
Second one: my production guard set its "checked" flag before the check finished. The integration user could not run the check. First call failed, every call after it skipped the guard. Now it only passes on proof that the org is not production.

**[70-85 s] Show `evals/results/live-checks.md`: 18/18.**
After the fixes, 18 of 18. The lesson: test as the real user, with the real license.

Evidence: `docs/ai-experiment-log.md` (F8, F10), `evals/results/live-checks.md`, `evals/results/deploy-summary.txt`.

---

## Recording notes

- Hide the terminal prompt if it shows a username or host name. Do not show the org's instance URL, org ID, username or any full record ID.
- Run `node scripts/load-synthetic-data.mjs <admin>` before recording so case states match the script.
- If a live take produces different numbers, use the live numbers and update the on-screen text, or show the committed result file instead of claiming a new run.

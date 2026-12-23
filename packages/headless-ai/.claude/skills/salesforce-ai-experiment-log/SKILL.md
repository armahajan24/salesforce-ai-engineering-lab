---
name: salesforce-ai-experiment-log
description: Record an AI-assisted failure, wrong assumption, misleading error or eval change as a new row in docs/ai-experiment-log.md. Use whenever a deploy, test, live check or eval fails because of something the AI assumed, or when an eval is changed after seeing results.
---

# Log an AI experiment row

Every failure goes into `docs/ai-experiment-log.md`. The log is the most useful output of this project, so keep it complete and plain.

## When to log

- A deploy or Apex test fails because generated code or metadata assumed something wrong.
- A runtime error message misled you (log the wrong diagnosis too, as F4b did).
- A live check or eval failed and the cause was the test, not the product (F12, F15).
- An eval dataset, keyword list or scoring rule changed after you saw results.
- Something could not be verified (F16, F17). "Not verified" is a result.

Do not log routine typos you fixed before running anything.

## Steps

1. Find the next ID: the highest `F<n>` in the table plus one. Use a letter suffix (`F4b`) only for a follow-up on the same problem.
2. Collect evidence first: the error text, the failing check ID, and the file path(s). If the output was not saved, say "(not kept)".
3. Add one row to the `## Log` table with these columns, in this order:

| Column | What to write |
|---|---|
| ID | `F<n>` |
| Requirement | What we were trying to achieve, in business or technical terms |
| AI assumption | What the generated code or plan took for granted |
| Implementation | What was built |
| Actual result | What the org or tool did. Quote error text exactly. Include counts (e.g. "4 of 18 checks failed"). |
| Failure | Short label: compile error, deploy error, wrong diagnosis, fail-open control, eval bug, not verified... |
| Root cause | Confirmed cause. If not confirmed, write "Likely (not confirmed): ..." |
| Resolution | What changed. If unresolved, say "Not resolved". |
| Learning | One sentence someone else can reuse |
| Evidence | Repo paths (results files, source files, tests). Never instance URLs, usernames, org IDs or record IDs. |

4. If the row changes a headline number, update `docs/results.md`, the README table and `linkedin-content/before-after.md`.
5. If an eval was changed, keep the old results file with a descriptive suffix (e.g. `.v1-dataset-bugs.json`) and say why in the row.

## Rules

- Never edit an old row to make it look better. Add a follow-up row instead.
- Do not invent numbers. If something was not measured, write "not measured".
- Use `|` only as a column separator. Escape or rephrase pipes inside cells.
- Plain language. Short sentences.

## Example

```markdown
| F12 | Live check for injection wrapping | The wrapped Description is a string | Check compared `Description` to a string | False FAIL: the sanitizer returns `{text, injectionSignals}` | Wrong test | Check written against an assumed shape | Fixed the check, not the product | A false FAIL costs as much review time as a false PASS. | `app/scripts/live-checks.ts` (UC2) |
```

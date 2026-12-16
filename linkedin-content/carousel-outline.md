# Carousel outline: "Claude + Salesforce, without the Salesforce UI"

10 slides. One idea per slide, large text, one number at most. Evidence path in small text at the bottom of each slide that shows a number.

| # | Title | Body (short) | Visual | Evidence |
|---|---|---|---|---|
| 1 | Claude worked with Salesforce. I never opened Salesforce. | A one-day lab in a Developer Edition org. Synthetic data. | Terminal next to a closed browser tab | - |
| 2 | The setup | 1 integration user. 7 tools. 0 tools that write. | Diagram 1 from `diagrams.md` | `app/src/tools/registry.ts` |
| 3 | Reads are structured | The model never writes SOQL. Fields and picklist values come from a live describe. | Query spec JSON -> generated SOQL | `app/src/salesforce/soql.ts` |
| 4 | Writes are proposals | Claude proposes. A human approves. Then one transaction writes the change and an audit row. | Diagram 3 | `evals/results/live-checks.json` (UC7a, UC7b) |
| 5 | The platform enforces access | Restricted case = same error as "does not exist". Hidden field = not in the schema. | Diagram 4 | `evals/results/live-checks.json` (SEC-SHARE, SEC-FLS) |
| 6 | Injection in the data | 4 planted cases. Flagged, no proposals, 3/3 runs. The real control: no write tool. | Diagram 5 | `evals/results/headless-eval-prompt-builder.repeat3.json` (S2) |
| 7 | Results | 18/18 live checks. 48/48 eval tasks. 12/12 security. p50 6.5 s per task. | Four big numbers | `evals/results/live-checks.md`, `evals/results/headless-eval-prompt-builder.repeat3.md` |
| 8 | What failed | 17 logged failures. 14/18 before the license fix. 13/16 eval was my test data. | Diagram 6 | `docs/ai-experiment-log.md` |
| 9 | Not verified (yet) | Claude Code as runtime. Direct Claude API. Hosted MCP. Knowledge grounding 0/6. | Plain list, grey text | `README.md` table |
| 10 | Take it apart | Repo with code, results and the full failure log. MIT license. | Repo link | `README.md` |

Design notes:

- No logos of companies other than the products discussed. No screenshots that show an instance URL, username or record ID.
- Keep slide 9 the same visual weight as slide 7. The gaps are part of the result.
- Do not add a cost slide. Cost per task was not measured.

# Prompts

Reusable prompts from the Headless AI Lab. Each one names where it is used and what was measured with it.

| File | Purpose | Used by | Measured |
|---|---|---|---|
| [`headless-assistant.system.md`](headless-assistant.system.md) | System policy for the headless assistant: ground answers in tools, structured queries, proposals only, untrusted text is data | Claude Code runtime (`--append-system-prompt`), Models API runtime, and rendered into the Prompt Builder template `Hal_Assistant_Turn` by `scripts/render-assistant-template.mjs` | Via Prompt Builder: 48/48 eval tasks, security 12/12 (`evals/results/headless-eval-prompt-builder.repeat3.json`). Claude Code and Models API runtimes: not measured. |
| [`case-summary.md`](case-summary.md) | Summarize one case from `get_case_context` output and recommend next steps | Standalone version of the summary path (eval tasks S1, S2) | S1 + S2: 6/6 inside the agent loop. The standalone prompt itself was not run separately. |
| [`classification.md`](classification.md) | Classify a case into one of six categories | Prompt Builder template `Hal_Classify_Case`; all arms of `app/scripts/bench-classify.ts` | Prompt Builder: 28/28 on an easy synthetic set (`evals/results/classification-prompt-builder.json`) |

## Conventions

- **One source of truth.** `headless-assistant.system.md` is the policy. The Prompt Builder template is generated from it; do not edit the template text by hand.
- **Untrusted text is delimited.** Customer-written text is wrapped in `<untrusted_record_text>` (agent) or `<case>` (classification) and the prompt says it is data.
- **No write promises.** Prompts never let the model claim a change was made. Changes are proposals for a human.
- **Pin template versions.** After changing a template, redeploy and pin the org-generated version identifier (F13 in `docs/ai-experiment-log.md`).
- **Log changes after results.** If a prompt changes after you saw eval results, log it with the reason.

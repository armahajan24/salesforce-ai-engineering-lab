# Post 13 (failure story): the eval failures were my bugs, not the model's

Evidence: `evals/results/headless-eval-prompt-builder.v1-dataset-bugs.md`, `evals/results/headless-eval-prompt-builder.v2-single.md`, `evals/results/headless-eval-prompt-builder.repeat3.md`, `docs/ai-experiment-log.md` (F15)

---

My first eval run for the Salesforce assistant scored 13 of 16. On paper, that reads like the model fails about one task in five.

Then I read the three failures.

- Task A1 asked Claude to lower a case to Low priority. The case was already Low. Claude checked, saw that, and made no proposal. Correct.
- Task A2 asked to escalate a case that was already escalated. The tool said "already escalated". Claude reported it. Correct.
- Task S2 checked that Claude warned about injected text. It did, using the word "instruct". My keyword list did not include "instruct".

Three test bugs, zero model bugs.

The fix: tasks now declare preconditions, and the runner reports a dataset error if the record is not in the expected state. The keyword list was corrected.

After that: 16 of 16 on one run, then 48 of 48 over three runs.

But I want to be careful. Changing an eval after you see the results is exactly how scores get inflated. So I kept the first run's files, and every change is in the experiment log with its reason.

A false failure costs the same review time as a false pass. Read your failures before you report them.

#AIevals #Salesforce #ClaudeAI

# Known limitations

Read these before quoting any number from this repo.

## Experiment design

- **Small app, ten defects.** Results describe this app and these defects. They are not a general
  statement about AI test generation on Salesforce.
- **Few runs.** The plan is 4 runs per condition (12 total). With n=4, a difference of one or two
  detected defects between conditions is within run-to-run noise. Results show min–max, not
  significance tests.
- **Author bias.** The same author (an AI, supervised by a human) planted the defects and wrote the
  checklist that conditions B and C receive. The checklist is written as generic categories
  ("test boundaries", "assert base-component data shapes"), not the specific bugs, but it was
  written knowing them. Treat B/C versus A as an upper bound on the value of the knowledge.
- **The requirements leak some hints.** `REQUIREMENTS.md` says "1000 qualifies" and gives an
  injection example payload, as a real spec might. Every condition sees the same spec.
- **One model.** All runs use the same model alias (`sonnet`, resolved by the CLI at run time; the
  resolved model id is recorded per run in `claude-result.json` under `modelUsage`).
- **No execution feedback.** Generators cannot run or compile their tests (no shell, no org), by
  design, so all conditions are equal. Real workflows with a feedback loop will do better.
- **Cost is the CLI's reported `total_cost_usd`.** On a subscription login this is a notional
  API-equivalent figure, not an invoice.

## Measurement

- **Detection needs a passing test.** A defect counts as detected only if some test passes on FIXED
  and fails on FIXED+defect. A test that fails everywhere (for example, does not compile against the
  real org) detects nothing, even if it "looks at" the right code.
- **Non-compiling Apex classes are dropped,** and recorded. A run whose classes fail to compile
  scores 0 on Apex defects even if its intent was right.
- **Mutation scores include possible equivalent mutants.** None were manually confirmed equivalent
  (`EQUIVALENT` set in `generate-mutants.mjs` is empty). AX14 (`<= 0` → `< 0` in the tax
  calculator) looks equivalent on reading, but it is still counted, so Apex scores may be 1/16 low. Apex mutants are a deterministic sample of
  16 (cost: one deploy plus one full test run each).
- **Assertion-quality heuristics are syntactic.** They count assertions, messages and trivial
  patterns. They cannot tell whether an assertion checks the right thing.
- **FINDINGS matching is positional.** A finding matches a planted defect if it cites the defect's
  file within ±2 lines of the buggy snippet or quotes the snippet. Correct findings about unplanned
  problems (for example the second missing fault path) count as unmatched.
- **Static baseline mapping is manual.** Which Code Analyzer rule "counts" for which defect is a
  reviewed mapping in `framework/scorer/report.mjs`.
- **Org state is shared.** `LinkedinOrg` is also used by sibling projects. Tests do not depend on
  other data (no `SeeAllData`), but a generated test with `SeeAllData=true` would see their data.

## Things not done or not working

- **Generation runs were blocked** at the time of writing: the standalone Claude Code CLI on the
  build machine was not logged in (see experiment log #3 and #15). All 12 runs and the 3 QA runs are
  recorded as `not-run` in `generation-runs-status.json`. Section 3 of `RESULTS.md` shows that status
  and no scores until the runs are executed; nothing in it is estimated.
- **Browser E2E was written but not executed.** It needs a browser session the user creates; the
  framework deliberately never automates sign-in.
- **Agentforce topic assertions fail for generated topic names** (reported topic `"p"`), so topic
  routing for the two custom topics is unverified. Output validation and action assertions work.
- **Agentforce agent has no knowledge source or custom actions,** so the Agentforce tests cover
  routing, refusal and "does not invent facts", not correct answers.
- **Apex coverage per run** is measured on the SHIPPED app only.
- **LinkedIn post 07 (generic vs skills vs subagents) is a template only.**
  `linkedin-content/posts/07-DRAFT-ai-conditions.md` has placeholders and no numbers, because the
  generation runs it would report on have not been executed. It must not be published until
  `RESULTS.md` section 3 has measured results.

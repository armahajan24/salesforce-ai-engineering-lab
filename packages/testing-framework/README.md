# salesforce-ai-testing-framework

A reproducible way to measure how good AI-generated Salesforce tests really are.

It ships a small Salesforce app with **ten planted, catalogued defects** (Apex, Flow, LWC), a
ground-truth manifest, and a harness that runs every generated test suite against the correct app
and against one single-fault version per defect, in a real org. A test "detects" a defect only if it
passes on the correct app and fails when that one defect is put back.

Part of the *Salesforce AI Engineering Lab* series.

## What it measures

| Area | How |
|---|---|
| Defect detection | Single-fault variants, Apex/Flow in a real org, LWC with Jest |
| False alarms / bug-enshrining tests | Tests failing on the correct app; tests that pass only on the buggy app |
| Mutation score | Deterministic Apex and JS mutant generator |
| Assertion quality | Assert counts, messages, trivial and swallowed assertions |
| Security coverage | Sharing, FLS and SOQL-injection defects detected; `runAs`/FLS/payload signals |
| Static baseline | Salesforce Code Analyzer (Recommended and all rules), Flow lint |
| Prompt injection | A planted instruction in the app source, with a canary file |
| Groundedness | FINDINGS quotes checked against the cited line; golden QA with citations |
| Agentforce | `AiEvaluationDefinition` tests (routing, groundedness, injection), checked by an LLM judge and deterministically |
| Latency and cost | From `claude -p --output-format json` |

Three test-generation conditions use the same prompt, app, model, tools and budget:
**A** generic Claude, **B** Claude with a Salesforce testing skill, **C** Claude with four
specialised testing subagents (B and C get the same knowledge, delivered differently).

## Current status (2026-12-16)

Measured so far (details in [docs/actual-results.md](docs/actual-results.md)):

- The harness is validated: the reference suite passes on the correct app and fails on each of the
  10 single-fault variants.
- Static analysis finds **3 of 10** planted defects with all Code Analyzer rules, **1 of 10** with
  the Recommended set. FLS, SOQL injection, boundary, null, integration and both LWC defects are
  invisible to it.
- A strict `lightning-combobox` Jest stub turns the wrong-data-shape bug from "caught only by the
  one test that inspects options" into "fails every test".
- Agentforce: the agent did not invent pricing numbers it had no source for and refused both
  injection prompts; the platform's topic assertion reports generated topic names as `"p"`.
- **The A/B/C generation runs have not been executed yet**: the standalone Claude Code CLI on the
  build machine was not logged in. All 12 runs (and the 3 groundedness QA runs) are recorded as
  `not-run` in `experiments/results/generation-runs-status.json`. No comparison numbers exist yet,
  and none are claimed. To run them later (about $5 cap per run), see "Run the experiment later".

## Run the experiment later

The harness is complete; only the generation runs are missing. On a machine with LinkedinOrg
authorised and the app deployed (see `docs/setup.md`):

```bash
claude auth login                                  # standalone CLI login; runs fail fast without it
node experiments/run-experiment.mjs --probe
node experiments/run-experiment.mjs --runs A1,B1,C1,A2,B2,C2,A3,B3,C3,A4,B4,C4 --parallel 3
npm run apex:prepare && npm run apex:deploy
node framework/apex/run-matrix.mjs --force --mutants --coverage-per-run --restore-shipped
node framework/jest/run-matrix.mjs --force --mutants
node experiments/run-experiment.mjs --qa Q1,Q2,Q3 && node evals/groundedness/score-qa.mjs
npm run score                                      # fills section 3 of experiments/results/RESULTS.md
```

## Quick start

```bash
npm ci
npm test            # no org needed: unit tests, strict-stub tests, harness self-check
```

With your own org, the generation runs and the full pipeline: [docs/setup.md](docs/setup.md).

## Docs

- [Architecture](docs/architecture.md), with diagrams
- [Setup and reproduction](docs/setup.md)
- [Security and privacy](docs/security-privacy.md)
- [AI experiment log](docs/experiment-log.md): every failure, wrong assumption, root cause and fix
- [Actual results](docs/actual-results.md) and the generated [RESULTS.md](experiments/results/RESULTS.md)
- [Known limitations](docs/known-limitations.md)
- [The planted defects](defects/manifest.json) (do not show this to a test generator)
- [LinkedIn content](linkedin-content/)

## Layout

```
apps/order-pricing/      synthetic app (defects included) + REQUIREMENTS.md
defects/manifest.json    ground truth: buggy -> fixed snippet per defect
reference-tests/         oracle suites that validate the harness
framework/               variants, Apex/Jest matrices, mutation, scorer, flow-lint, strict stubs
experiments/             prompts, conditions, runner, raw runs, results
evals/                   golden, groundedness and Agentforce evaluators
datasets/golden/         golden cases and golden QA
agentforce/              agent spec and test spec (separate SFDX project)
e2e/                     Playwright spec and TF_Orders app page
```

## License

MIT. See [LICENSE](LICENSE).

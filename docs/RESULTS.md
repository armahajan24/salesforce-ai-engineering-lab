# Actual results

Measured on 2026-12-16: Windows 11, Node 23.6.1, Claude Code 2.1.90, sf CLI 2.159.7,
Code Analyzer plugin 5.16 (core 0.53.0), validation org = personal Salesforce Developer Edition
(API 68.0; components deployed at API 65.0). Everything here is reproducible from the repo.
**Measured** results and **not-yet-measured** items are kept in separate sections.

## Measured

### 1. Regression tests: 99/99 pass

`npm test`

| suite | tests | what it proves |
|---|---|---|
| apex | 19 | 15 fixtures: exact (rule, line) match, 0 missed / 0 extra; every rule exercised; CRLF = LF; < 50 ms for 2,000 lines |
| flow | 27 | ported analyzer suite (was 26/27 on Windows before the CRLF fix) |
| lwc | 3 | exact match on bad/good components; every rule exercised |
| metadata | 4 | permission-set rules; disabled permissions ignored |
| impact + preflight | 7 | references across Apex/Flow/LWC/permission sets; object disambiguation; RunSpecifiedTests computation |
| hooks | 28 | 21 org-guard policy cases + 7 end-to-end spawned-hook tests (stdin payload → exit code) |
| cli + structure | 7 | CLIs, manifest/marketplace consistency, every skill/agent well-formed, all skill links resolve |
| privacy | 4 | no Ids, emails, org URLs, home paths or denylisted terms in the repo |

### 2. Plugin packaging

| check | result |
|---|---|
| `claude plugin validate .` | passed (after removing keys the 2.1.90 schema rejects, see experiment log #14) |
| `claude plugin validate plugins/sf-ai-toolkit` | passed |
| `claude plugin marketplace add <repo>` + `install --scope local` | installed, `0.1.0`, enabled; then uninstalled and removed |
| headless `--plugin-dir` init event | 9 skills + 6 agents loaded as `sf-ai-toolkit:*`; no user-level agents leaked in with `--setting-sources project` |

### 3. Real org: governor-limit defect compiles, then fails

Same 200-record test class, two implementations of `TkContactRollupService`
(`validation/defective-project`, `validation/sample-project`), check-only deploys:

| | analyzer (before deploy) | compiles | 200-record test | other tests | coverage |
|---|---|---|---|---|---|
| defective (SOQL + DML in loop, no sharing) | 3 HIGH, 1 MEDIUM, 1 LOW | **yes** | **fails**: `System.LimitException: Too many SOQL queries: 101` | n/a | n/a |
| fixed (aggregate query, one DML, `with sharing`, `USER_MODE`) | 0 findings | yes | passes | 2/2 pass | 14/14 lines (100%) |

The fixed version was then **deployed** (`status: Succeeded`, 2 components, 3/3 tests,
`checkOnly: false`). Evidence: `validation/evidence/raw/validate-*.json`, `deploy-sample-project.json` (sanitized).

### 4. Salesforce Code Analyzer on the same fixtures

`sf code-analyzer run --workspace tests/fixtures --rule-selector Recommended` → 83 violations
(18 High, 17 Moderate, 48 Low). Comparison against the 45 seeded defects
(`validation/evidence/code-analyzer-comparison.md`):

| | count |
|---|---|
| seeded defects detected by sf-ai-toolkit | 45/45 (**by construction**: the fixtures were written for it) |
| seeded defects detected by Code Analyzer with an equivalent rule | 25/45 |
| Code Analyzer violations on the 7 clean fixtures | 10 (ApexDoc, annotation casing, braces, runAs) |
| sf-ai-toolkit findings on the 7 clean fixtures | 0 |

Defect classes Code Analyzer's *Recommended* set did not flag here: Agentforce invocable
descriptions, indirect SOQL/DML in loops, literal credential/endpoint (partially), test
assertions / SeeAllData, permission-set risks, some LWC issues. Code Analyzer covers far more
than this toolkit overall (CPD, RetireJS, SFGE, ApexGuru...); it remains the CI gate.
On the deployed sample, Code Analyzer reports 8 Low findings (ApexDoc, `@IsTest` casing, runAs
suggestions) and 0 High/Moderate.

### 5. Hook latency

| path | measurement |
|---|---|
| `analyzeApex` in-process, 50-line class | median 0.33 ms, p95 0.90 ms (200 runs) |
| `post-edit-scan.js` end-to-end incl. Node start-up | median 993 ms, min 727, max 2,410 (20 runs) |

### 6. Org guard dogfooding

Every org command in this project went through the guard (`validation/*/.sfai.json`,
`benchmarks/.sfai.json`, allowlist = the single lab org). Blocked as intended, verified by
running the real hook: a non-allowlisted alias, a deploy without `--target-org`, and
`RunLocalTests`.

### 7. Benchmark harness self-check

Hidden acceptance tests run against reference solutions: T1 3/3, T2 4/4, T3 2/2 (all 100%
coverage). Run against the unfixed T3 starter: 0/2. So the hidden tests discriminate. See
`benchmarks/README.md`.

## Not yet measured

### Benchmark: generic Claude vs Claude + toolkit

**Status: not run: standalone claude CLI not logged in.** The harness is complete and dry-run verified (24 planned
runs), but the headless `claude` CLI on the measurement machine is not logged in
(`claude auth status` → `loggedIn: false`). The one attempted run returned an auth error; it is
not a result and no cost, token or timing figure from it is reported. `run.js` now checks the login
first and records nothing when logged out. A desktop-app session does not log in the terminal CLI, no API key is
configured, and the desktop app's internal credentials were deliberately not reused.

To run it later (≤ 30 runs, `--max-budget-usd 3` each):

```bash
claude auth login
node benchmarks/run.js --reps 4 --model sonnet
node benchmarks/score.js --org LinkedinOrg
node benchmarks/summarize.js
node scripts/sanitize-evidence.js benchmarks/results
```

Results then appear in `benchmarks/results/summary.md`, raw stream JSON in
`benchmarks/results/raw/`. No benchmark numbers are claimed anywhere in this repo until then.

### Also not measured

- Behaviour next to the official `salesforce-development` plugin (needs Claude Code ≥ 2.1.222).
- Recall on real-world (non-fixture) code bases.

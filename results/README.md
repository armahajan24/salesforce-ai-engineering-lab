# Results

Written by scripts, never by hand. `npm run demo` replaces the files in `flagship/`; Git keeps earlier versions.

| File | Written by |
|---|---|
| `flagship/lifecycle-org.json` | `npm run demo -- --org --chat --scripted-approval` |
| `flagship/lifecycle-offline.json` | `npm run demo` |
| `flagship/seeded-defects.json` | `npm run defects -- --org --out results/flagship/seeded-defects.json` |
| `flagship/latency.json` | `packages/headless-ai/app/scripts/latency-probe.ts` |
| `flagship/PULL_REQUEST.md` | `npm run demo -- --org ...` |
| `regression/headless-live-checks-2026-12-23.json` | The original 18 live checks after the merge: 18/18. A first run got 16/18 because the test data had not been reset |

Older results stay in their packages. "Scripted approval" means no person took part.

The trace numbers its steps after the 14 stages of the plan. Stage 12 (the headless interface) runs inside step 11, and stage 14
(capturing results) is the trace itself, so a full run records 12 steps.

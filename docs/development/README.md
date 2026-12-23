# Development

| To add | Change | Then |
|---|---|---|
| An analyzer rule | `packages/engineering-toolkit/plugins/sf-ai-toolkit/lib` | Add a fixture with `// expect: rule-id` and one that must stay clean |
| A read tool | `packages/headless-ai/app/src/tools` | Wrap user-written text with `sanitizeRecord` |
| A write | A proposal kind in `proposals/store.ts`, a branch in `executor.ts` | Test: no write before approval, one write after, audit row, stale values refused |
| A seeded defect | `packages/testing-framework/defects/service-requests.json` | The snippet must occur exactly once in the file |
| A flagship component | `salesforce/force-app` | Add it to the design manifest, or `design:check` fails |

`npm test -- --list` shows the suites, and `npm test -- --only toolkit,shared` runs some of them.

Code shared by two packages goes to `packages/shared`. Code the plugin needs stays inside the plugin.

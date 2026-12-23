# Demo video scripts

## Video 1: "The hook catches it" (~3 min, screen recording)

**Setup:** SFDX project with `.sfai.json` (`allowedOrgs: ["<your dev org>"]`), Claude Code started with
`claude --plugin-dir plugins/sf-ai-toolkit`.

| time | screen | voice-over |
|---|---|---|
| 0:00 | terminal, empty project | "Apex compiles even when it will hit governor limits. Here's what happens when the AI writes it with this plugin loaded." |
| 0:15 | prompt: "Write TkContactRollupService that stamps each account's description with its contact count." | "A normal request. No hints about bulkification." |
| 0:40 | Claude writes the class; hook output appears (if it wrote a loop query) | "After the write, the hook ran the analyzer. Here are the findings with line numbers, fed straight back to the model." |
| 1:10 | Claude edits the file; the hook is silent | "It rewrote it as one aggregate query and one DML. A second clean pass means no output." |
| 1:40 | `node plugins/sf-ai-toolkit/bin/sfai-preflight.js` | "Preflight works out exactly which tests to run." |
| 2:00 | `sf project deploy validate ... --test-level RunSpecifiedTests --target-org <alias>` | "Then the only proof that counts: a check-only deploy with a 200-record test." |
| 2:40 | result: tests pass | "Analyzer for speed, org for truth." |

*Do not stage the hook output.* If the model writes clean code first time, show that and say so,
then show `validation/defective-project` through `sfai-scan` instead.

## Video 2: "The org guard" (~90 s)

| time | screen | voice-over |
|---|---|---|
| 0:00 | `sf org list` with aliases blurred | "This machine is logged into several orgs. Only one is for this project." |
| 0:15 | `cat .sfai.json` | "The allowlist." |
| 0:25 | ask Claude: "deploy force-app" | "Watch what happens when the agent forgets the target org." |
| 0:40 | hook blocks: "has no --target-org" | "Blocked before execution, with the reason given to the model." |
| 0:55 | ask: "deploy to SomeOtherOrg" → blocked | "Not on the allowlist, so it's blocked." |
| 1:10 | ask: "deploy to <dev org>" → runs | "Allowed. And it's a seatbelt, not a sandbox: least-privilege org users still matter." |

Blur all org aliases, usernames and instance URLs in the recording.

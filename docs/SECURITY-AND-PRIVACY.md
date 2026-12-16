# Security and privacy

## What the plugin does on your machine

| Component | Reads | Writes | Network | Runs |
|---|---|---|---|---|
| `post-edit-scan.js` hook | the file Claude just wrote, `.sfai.json`, `.claude/flow-config.yaml` | nothing | none | `node` |
| `org-guard.js` hook | the Bash command text, `.sfai.json` | nothing | none | `node` |
| `bin/sfai-*.js` | files/dirs you pass | stdout only | none | `node` |
| skills / agents | prompt text only | n/a | n/a | n/a |

No telemetry, no MCP servers, no external calls. The analyzers never send code anywhere.

## Org safety model

The org guard exists because a developer machine is often authenticated to many orgs
(production, client sandboxes, personal dev orgs) at once. An agent that runs
`sf project deploy start` without `--target-org` hits whatever the CLI default org happens to be.

- **Allowlist, not denylist:** list the orgs a project may touch in `.sfai.json`.
- **Explicit target required:** implicit default orgs are blocked.
- **Default-org changes blocked:** an agent cannot redirect future commands.
- **Shared-org courtesy:** optionally block `RunLocalTests` / `RunAllTestsInOrg`.

Limits: the guard parses command text. It cannot see an `sf` call made from inside a script
file the agent wrote (`node deploy.js`), and it does not inspect PowerShell tool calls. It is
a seatbelt against mistakes, not a sandbox against a hostile agent. Use OS-level isolation
and least-privilege org users for that.

## Data handling in this repository

- All Apex test data, fixtures and sample records are synthetic (`TK ...` names,
  `example.com` emails, Ids such as `005000000000001AAA` that are obviously fake).
- CLI and benchmark output is passed through `scripts/sanitize-evidence.js` before commit:
  org/user/deploy Ids, user names, emails, My Domain URLs, session ids and home-directory
  paths are redacted. Measured numbers and structure are kept.
- `tests/privacy/privacy.test.js` fails the build if Ids, personal emails, My Domain URLs,
  home paths, or any term from a local denylist appear in the repo. The denylist is read from
  `SFAI_PRIVACY_DENYLIST` (a path) or the git-ignored `.privacy-denylist.txt`, and is never
  committed; `.privacy-denylist.example.txt` shows the format with placeholder terms.
- Commits use a GitHub `noreply` address.

## Validation org used for the evidence

A personal **Developer Edition** org (confirmed via `Organization.OrganizationType`), shared
with sibling lab projects. Everything deployed is prefixed `Tk`/`TK_`; tests run only with
`RunSpecifiedTests` naming our own classes; check-only validation is used wherever possible.
Two classes were deployed for real (`TkContactRollupService`, `TkContactRollupServiceTest`).

## Reporting a vulnerability

Open a GitHub issue without exploit details and ask for a private contact, or use GitHub's
private vulnerability reporting once enabled on the repository.

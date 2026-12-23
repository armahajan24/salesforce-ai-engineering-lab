# Security

## What protects what

| Threat | Control | Checked by |
|---|---|---|
| The assistant reads something it should not | Private sharing, one restricted integration user, field permissions | Personnel request invisible in the org run |
| The assistant changes a record | It has no write tool; it can only propose | Tool list check, unit tests |
| A web page approves for the user | Local address and host name only, custom header, explicit confirmation | 403 and 400 checks |
| An approval is used twice or too late | One-time state, idempotency key, record version checked by the app and again by Salesforce | Replay and stale tests |
| A change without an audit row | Same transaction, or rollback | Apex test that makes the audit fail |
| Instructions hidden in a record | Text is delimited and flagged; more importantly, there is nothing dangerous to trigger | Injection request in the demo data |
| Wrong org | Allowlist, explicit target, no default-org change, no repointed alias; blocks when its configuration is broken | Guard tests |
| Production | Runtime refuses orgs it cannot prove are non-production | Guard tests in headless-ai |
| Secrets in Git | Scan of files and full history | `npm run privacy -- --history` |

## Review on 2026-12-23

A read-only review by a separate AI agent reported three high, six medium and one low finding: ways around the org guard, a stale check
that ignored other fields, no host check in the web backend, and an audit failure that went unnoticed. All ten are fixed for the flagship and the shared
code, with regression tests for all but the host check and the approver name in the update path. The [experiment log](../research/EXPERIMENT-LOG.md)
has the details (L14 to L17). No person with a security background has reviewed the repository.

## Known gaps

- The older case-closing action (`HalCaseResolutionService`) still ignores a failed audit insert and records the integration user as approver. The
  flagship version is fixed; this one was left as it was measured.
- The guard reads command text. A script file or an encoded command that calls `sf` is not inspected.
- The version check works in whole seconds. Two edits in the same second can look like one.

- The approver is a name from an environment variable. Anyone at the keyboard can approve.
- Delimiters do not stop prompt injection. They help the model and the reviewer; the missing write tool is the control.
- A person can approve a bad proposal. The screen shows before and after values, not whether the change is wise.
- `SRM_Demo_Data` can modify all service requests. It is for the admin who resets demo data. Do not assign it to anyone else.
- The secret scan matches patterns. It can miss a secret in an unusual format.

Module details: [headless-ai](../../packages/headless-ai/docs/security.md), [toolkit](../../packages/engineering-toolkit/docs/SECURITY-AND-PRIVACY.md),
[testing](../../packages/testing-framework/docs/security-privacy.md), [advisor](../../packages/architecture-advisor/docs/SECURITY-AND-PRIVACY.md).

# Service request management (REQ-101)

Adds internal service requests with an AI assistant that can propose changes but never make them.

**Why:** see `salesforce/requirements/REQ-101-service-requests.md`. **Design:** `docs/architecture/service-requests-design.md` (ADR-101).

## Verification

| Step | Result |
|---|---|
| Requirement is structured and testable | passed |
| Existing metadata discovered | passed |
| Design invents nothing and is complete | passed |
| Implementation passes preflight | passed |
| Static analysis has no high or critical finding | passed |
| Component and tool tests pass | passed |
| Seeded defects are caught by the layer that should catch them | passed |
| Security and impact reviewed | passed |
| Check-only validation and Apex tests in the dev org | passed |
| Exposed over MCP and used through the headless app | passed |
| Approval gate before every write (approved by a script, not a person) | passed |

Org validation: 25/25 components, 14/14 Apex tests, check-only.

## Reviewer checklist

- [ ] The sharing rule still excludes Personnel requests
- [ ] No new tool writes to Salesforce or approves a proposal
- [ ] `SRM_Integration` has no create, delete, View All or Modify All
- [ ] Rollback: remove permission set assignments first, then the `Srm`/`SRM_` metadata

Open it with: `gh pr create --draft --body-file results/flagship/PULL_REQUEST.md`

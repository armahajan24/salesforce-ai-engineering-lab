# Deployment

Dev orgs only. No script here deploys on its own; `scripts/org-validate.mjs` saves nothing without `--deploy`.

1. `npm run preflight -- --project salesforce`
2. `npm run test:org`
3. Review the generated `results/flagship/PULL_REQUEST.md` and open the pull request yourself.
4. After the merge, a person runs `node scripts/org-validate.mjs --deploy`.

**Roll back:** remove the `SRM_*` permission set assignments first, which ends all access at once. Then deploy a destructive
change for the `Srm`/`SRM_` metadata. Deleting the object deletes its records. Audit rows in `Hal_Action_Audit__c` stay.

## Public release checklist

Published on 2026-12-23 by the owner's decision. The privacy scan of files, history and CI logs was clean that day. Open boxes are still to do.

- [x] CI is green on `main`
- [x] `npm run privacy -- --history` passes with the private term list present
- [ ] A person has read the README, the results and the LinkedIn content
- [ ] The org alias and test user names in the docs are acceptable to publish
- [ ] Employer policy on side projects and open source has been checked
- [ ] GitHub secret scanning and push protection are on
- [ ] Decide what happens to the four original repositories: one of them public next to this one would confuse readers
- [ ] A person has approved a change in the terminal once, so that claim is no longer "not verified"

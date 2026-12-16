---
name: sf-deployment
description: Safe Salesforce deployments with the sf CLI - local preflight (meta.xml, API versions, test-class mapping), check-only validate with RunSpecifiedTests, explicit --target-org on every command, org allowlist guard, quick deploy, destructive changes last, rollback plan. Use for "deploy", "validate", "release", "package.xml", "destructive changes", deployment failures.
---

# Deployment

The plugin's org-guard hook blocks `sf` org commands that have no explicit
`--target-org`, target an org outside the project allowlist (`.sfai.json`), change the CLI
default org, or (optionally) run `RunLocalTests` / `RunAllTestsInOrg`. If it blocks you,
**do not work around it**. Report the block to the user.

If the official `salesforce-development` plugin is installed, its deploy skills and
production/destructive gates also apply. The two are complementary: the official
gates protect production orgs; this guard enforces *which* orgs this project may touch at all.

## Sequence

1. **Preflight (local, seconds)**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-preflight.js" --source-dir force-app
   node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-scan.js" force-app --fail-on HIGH
   ```
   Fix every HIGH. Preflight prints the exact `RunSpecifiedTests` command for the classes
   being deployed.
2. **Static analysis**: `sf code-analyzer run --workspace force-app --view table`.
3. **Validate (check-only, runs tests, changes nothing)**
   ```bash
   sf project deploy validate --source-dir force-app \
     --test-level RunSpecifiedTests --tests MyServiceTest --target-org <alias> --wait 30
   ```
4. **Deploy**: `sf project deploy quick --job-id <validated id> --target-org <alias>`, or
   `sf project deploy start` with the same test flags.
5. **Destructive changes go last**, in their own deployment, after the referencing code is
   gone (run `sfai-impact` first).
6. **Record evidence**: deploy id, component count, test pass/fail and coverage, copied
   from CLI JSON output (`--json`). Never summarise a deployment you did not see succeed.

## Rollback

Keep the previous version deployable (tag or branch). For data-shape changes
(field type, deletes) rollback is not a redeploy. Plan backups/exports first.

## Common failures

| Error | Usual cause |
|---|---|
| `No source-backed components present` | wrong `--source-dir`, or `.forceignore` excludes it |
| `Average test coverage across all Apex Classes and Triggers is X%` | test list does not cover a deployed class: rerun preflight |
| `Dependent class is invalid` | a referenced class is not in the deployment and not in the org |
| `Field ... does not exist` | field deployed in the same package but FLS/profile missing, or API version mismatch |

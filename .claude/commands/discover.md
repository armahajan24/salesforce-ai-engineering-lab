---
description: Read-only metadata discovery for a local folder or an approved org alias
argument-hint: <folder> | org <alias> <manifest.xml>
---

Arguments: $ARGUMENTS

- Folder: `node scripts/discover.mjs --source <folder> --out .tmp/discover-<name>`
- Org: `node scripts/discover.mjs --target-org <alias> --manifest <manifest.xml> --out .org-snapshots/<alias>`
  The alias must be listed in `config/approved-orgs.json`. Only retrieve, list, describe and SELECT
  queries are allowed; the PreToolUse hook blocks anything else.

Then summarise `inventory.md`: custom objects and fields, automation per object (triggers vs flows
and their order), integration points (named credentials, callouts), permission sets that grant
edit on sensitive fields, and anything that looks like an unfinished or duplicated feature.
Report counts from `discovery-meta.json`. Do not speculate about components that are not in the inventory.

---
name: salesforce-metadata-discovery
description: Read-only discovery of Salesforce metadata (objects, fields, Apex, triggers, Flows, permission sets, named credentials, dependencies) from a local SFDX folder or an approved org alias via sf project retrieve, sf org list metadata, sobject describe and the Tooling API MetadataComponentDependency. Use before designing or assessing a change.
---

# Salesforce metadata discovery (read-only)

## Supported discovery only

| Need | Command (wrapped by `scripts/discover.mjs` / `src/lib/sf.mjs`) |
|---|---|
| Component source | `sf project retrieve start --manifest <package.xml> --target-org <approved-alias>` into a throwaway project under `.org-snapshots/` |
| What exists, by type | `sf org list metadata --metadata-type <Type> --target-org <approved-alias>` |
| Standard fields | `sf sobject describe --sobject <Object> --target-org <approved-alias>` (`scripts/snapshot-standard-schema.mjs`) |
| Dependencies | `sf data query --use-tooling-api --query "SELECT ... FROM MetadataComponentDependency ..."` |

Every `sf` call goes through `src/lib/readonly-policy.mjs`: allowlisted subcommands only, an explicit
`--target-org` that must be in `config/approved-orgs.json`, SELECT-only queries. The same policy runs as a
PreToolUse hook (`.claude/hooks/readonly-guard.mjs`). No deploys, no data writes, no anonymous Apex,
no scratch orgs, never the CLI default org.

## Steps

1. Pick the scope: a fixture folder, or a `manifest/*.xml` limited to what the requirement touches.
2. Run `node scripts/discover.mjs ...` (see `/discover`).
3. Read `inventory.md` first; open source files only for details the inventory does not carry.
4. Optional cross-check: `node scripts/compare-dependencies.mjs .org-snapshots/<alias>` compares the static
   parser's Apex/Flow edges with `MetadataComponentDependency`.

## Known gaps

- `MetadataComponentDependency` returns at most 2,000 rows per query and does not cover every metadata type.
- The static parser reads Apex with regular expressions, not a compiler: dynamic SOQL, `Type.forName` and
  string-built references are invisible to it.
- Standard-field knowledge comes from the describe snapshot in `data/standard-schema.json`.

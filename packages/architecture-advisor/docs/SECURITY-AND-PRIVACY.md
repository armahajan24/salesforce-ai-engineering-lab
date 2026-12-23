# Security and privacy

## Read-only access model

This project reads org metadata. It never changes an org.

| Allowed (`src/lib/readonly-policy.mjs`) | Purpose |
|---|---|
| `sf project retrieve start` / `preview` | metadata source into a throwaway project under `.org-snapshots/<alias>/project` |
| `sf org list metadata` / `metadata-types` | what exists, by type |
| `sf sobject describe` / `list` | standard field snapshot |
| `sf data query` (SELECT only, no `--file`) | Tooling API `MetadataComponentDependency` |
| `sf --version`, `sf help` | local only |

Everything else is refused, including `sf org display` (it prints an access token) and `sf org list`
(it touches every authenticated org on the machine).

Additional conditions:

1. Every org command must name `--target-org` explicitly. The CLI default org is never used.
2. The alias must be in `config/approved-orgs.json` (gitignored; copy `config/approved-orgs.example.json`)
   or `ADVISOR_APPROVED_ORGS`. No list means no org access at all.
3. `--target-dev-hub`, `--set-default` and legacy `sfdx` are refused.
4. The same policy runs in two places: the Claude Code `PreToolUse` hook (`.claude/hooks/readonly-guard.mjs`)
   and the only module that spawns `sf` (`src/lib/sf.mjs`). `.claude/settings.json` also denies write
   commands as a third layer.
5. Only use an org you own and that holds no customer or personal data (a Developer Edition org).
   The project was built against one personal Developer Edition org.

What this does **not** protect against: a user running `sf` outside Claude Code, a compromised machine,
or someone editing the policy file. It is a guardrail for an AI assistant, not an access-control system.
Use an org user whose profile/permission sets are read-only if you need a hard boundary.

## What leaves the machine

| Data | Where it goes |
|---|---|
| Requirement text, skill text, inventory summary (component names, field types, picklist values, Apex method names) | the model provider, as the prompt |
| Apex/Flow source of the target (grounded mode, via Read/Grep) | the model provider, only the files the model chooses to read |
| Record data | nowhere. Discovery never queries records. |

For fixtures, everything is synthetic. For an org, review `.org-snapshots/<alias>/inventory.md` before
running the advisor: that is what the model will see.

## What stays out of git

- `config/approved-orgs.json` (your aliases)
- `.org-snapshots/` (raw retrieve, inventory, Tooling rows)
- `experiments/runs-org/` (prompts and designs that contain org component names)

Only aggregated counts from org runs are committed (`experiments/results.json`, `docs/ACTUAL-RESULTS.md`).

`data/standard-schema.json` is generated from describe calls but keeps standard fields only.
The first version leaked custom object names through polymorphic `referenceTo` lists
(e.g. `Task.WhatId`); the script now drops any reference containing `__`, and the committed file was
scrubbed and checked (`grep -c "__" data/standard-schema.json` returns 0). See EXPERIMENT-LOG entry 4.

## Headless run isolation

`scripts/advise.mjs` runs each trial in a fresh temp folder containing only the metadata source
(grounded) or nothing (ungrounded): no README, no CLAUDE.md, no project settings
(`--setting-sources project` in an empty folder), no MCP servers (`--strict-mcp-config` with an empty
config), tools limited to `Read,Grep,Glob` or none. The child process is started without the
`CLAUDECODE` variable, because `claude` refuses to start nested otherwise; nothing else is changed.

# Setup and installation

## Requirements

| | Version used for the measurements in this repo | Minimum |
|---|---|---|
| Claude Code | 2.1.90 | plugin + hooks support (2.x) |
| Node.js | 23.6.1 | 18 (analyzers use only the standard library) |
| Salesforce CLI `sf` | 2.159.7 | any v2, only for deploy/validate steps |
| Code Analyzer plugin | 5.16 (engine 0.53.0) | optional, for the comparison/CI gate |

## 1. Get the code

The GitHub repository is private. Cloning it, or adding it as a marketplace by `owner/repo`,
needs an account with access (`gh auth login`).

```bash
git clone https://github.com/armahajan24/salesforce-ai-engineering-lab.git
cd salesforce-ai-engineering-lab/packages/engineering-toolkit
npm test                      # about 100 tests, no install step needed
claude plugin validate ../..   # marketplace manifest, at the lab root
claude plugin validate plugins/sf-ai-toolkit
```

## 2. Install the plugin

**Persistent (recommended):**

```bash
claude plugin marketplace add /path/to/salesforce-ai-engineering-lab
claude plugin install sf-ai-toolkit@salesforce-ai-engineering-lab            # user scope
# or only for one project:
claude plugin install sf-ai-toolkit@salesforce-ai-engineering-lab --scope project
```

Inside an interactive session the same is `/plugin marketplace add ...` and `/plugin install ...`.
Once published on GitHub: `claude plugin marketplace add armahajan24/salesforce-ai-engineering-lab`.

**One session only (no config change):**

```bash
claude --plugin-dir /path/to/salesforce-ai-engineering-lab/plugins/sf-ai-toolkit
```

Verified on 2026-12-16 with Claude Code 2.1.90: `marketplace add` → `install --scope local` →
`plugin list` shows `sf-ai-toolkit@salesforce-ai-engineering-lab 0.1.0 enabled`; the installed
copy contains `agents/ bin/ hooks/ lib/ skills/` (9 skills). A headless session with
`--plugin-dir` lists the 9 skills and 6 agents as `sf-ai-toolkit:*`.

**Remove:**

```bash
claude plugin uninstall sf-ai-toolkit@salesforce-ai-engineering-lab
claude plugin marketplace remove salesforce-ai-engineering-lab
```

## 3. Configure a project: `.sfai.json`

Place it in the SFDX project root (the hooks search upward from the edited file / cwd).

```json
{
  "allowedOrgs": ["MyDevOrg", "my-uat-sandbox"],
  "requireExplicitTargetOrg": true,
  "blockDefaultOrgChange": true,
  "blockScratchOrgs": false,
  "blockRunAllTests": true,
  "hookFeedbackSeverity": "MEDIUM",
  "disabledRules": []
}
```

| key | default | effect |
|---|---|---|
| `allowedOrgs` | `[]` (any) | `sf` org commands may only target these aliases/usernames (case-insensitive) |
| `requireExplicitTargetOrg` | `true` | block org commands without `--target-org` / `-o` |
| `blockDefaultOrgChange` | `true` | block `sf config set target-org` |
| `blockScratchOrgs` | `false` | block `sf org create scratch` |
| `blockRunAllTests` | `false` | block `--test-level RunLocalTests` / `RunAllTestsInOrg` |
| `hookFeedbackSeverity` | `MEDIUM` | lowest severity the post-edit hook reports |
| `disabledRules` | `[]` | rule ids to ignore in this project |

`SFAI_ALLOWED_ORGS=OrgA,OrgB` overrides `allowedOrgs` for one shell.

Flow rules have their own team config, `.claude/flow-config.yaml` (see the `sf-flow` skill).

## 4. Using it next to the official Salesforce plugin

The official `salesforce-development` plugin (forcedotcom/sf-skills, v2.11.0 on 2026-12-14)
**requires Claude Code ≥ 2.1.222**, per its README. The measurements here used 2.1.90, so
side-by-side behaviour is **untested**. Expected interactions, from reading its manifest:

- Its `PreToolUse` deploy gates and this org guard both run on `sf project deploy`. Either can
  block; neither overrides the other.
- Its `PostToolUse` hook on `force-app/**` edits can **auto-deploy**; this plugin's post-edit hook
  only analyzes. If you use both, keep this plugin's analyzer feedback and review its
  auto-deploy setting.
- Skill names do not collide (`salesforce-development:platform-*` vs `sf-ai-toolkit:sf-*`).

## 5. CI (no Claude needed)

```yaml
- run: node plugins/sf-ai-toolkit/bin/sfai-scan.js force-app --fail-on HIGH
- run: node plugins/sf-ai-toolkit/bin/sfai-preflight.js --project .
```

## Troubleshooting

| symptom | cause / fix |
|---|---|
| `claude -p` prints `Not logged in` | the standalone CLI has its own login (`claude auth login`); a desktop-app session does not log in the terminal CLI |
| hook seems silent | findings below `hookFeedbackSeverity`; or the file type is not analyzed (only `.cls`, `.trigger`, `lwc/*/*.js`, `.flow-meta.xml`, permission sets/profiles) |
| `sf` returns exit 1 although it succeeded | seen with sf 2.159.7 on Windows; read `--json` `status`/`result.success` |
| `claude plugin validate` rejects `displayName` | older Claude Code schema; remove the key |

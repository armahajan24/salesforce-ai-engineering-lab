# Relationship to official Salesforce tooling

Research date: **2026-12-16**. Sources: GitHub repos of the official `forcedotcom` /
`salesforcecli` organisations and code.claude.com (fetched directly); developer.salesforce.com
pages returned HTTP 403 to automated fetches, so those claims rest on search snippets and are
marked as such. Full notes with every URL:
[research/official-salesforce-claude-tooling-2026-12-16.md](research/official-salesforce-claude-tooling-2026-12-16.md).

## What exists (and its status)

| Item | Status (as stated by the source) | Source |
|---|---|---|
| `salesforce-development` Claude Code plugin, marketplace `forcedotcom/sf-skills` | v2.11.0 (2026-12-14). **No GA/Beta label** for the Claude Code plugin; README says skills/plugins may be renamed or removed. Codex support labelled **Beta**. Requires Claude Code ≥ 2.1.222 | github.com/forcedotcom/sf-skills (README, plugin.json, CHANGELOG) |
| Same plugin in Anthropic's marketplace | `salesforce-development@claude-plugins-official`, may lag | sf-skills README |
| `salesforce-code-quality` plugin | v0.3.0; Code Analyzer skills + read-only `architecture-review` agent; no hooks | sf-skills plugin.json |
| Salesforce DX MCP server `@salesforce/mcp` | **End of life 2026-11-02**, repo archived | github.com/salesforcecli/mcp README; forcedotcom/mcp#46 |
| Metadata Grounding MCP server (bundled in the plugin) | **Beta** | Winter '27 developer guide [snippet] |
| Code Analyzer v5 | GA since 2025-05-13; engines pmd, cpd, eslint, regex, retire-js, sfge, flow, apexguru | Code Analyzer release notes / GitHub |

## What the official plugin already provides, so this toolkit does NOT

- Metadata **generation** skills (`platform-apex-generate`, `platform-apex-test-generate`,
  `automation-flow-generate`, objects, fields, permission sets, FlexiPages, reports...).
- Deploy/retrieve, manifest generation, destructive deploy, Apex run/test, SOQL, data skills.
- **Production** and destructive-deploy gates, LSP pre-checks, Apex/SOQL language servers.
- Code Analyzer skills and a Well-Architected review (in `salesforce-code-quality`).

## What this toolkit adds

| Gap | Toolkit answer |
|---|---|
| No deterministic analyzer feedback after each AI edit (LSP gives compile diagnostics, not governor-limit / CRUD / sharing rules) | `PostToolUse` analyzers, < 50 ms, no Java/Python |
| Gates protect *production*, but nothing restricts *which* orgs a project may touch | Allowlist org guard (`.sfai.json`) |
| Impact analysis needs an org (`metadata-discovery`) | Local, offline `sfai-impact` with explicit blind spots |
| Agentforce action quality (planner-facing descriptions) unchecked by default rules | `invocable-*-missing-description` rules + `sf-agentforce` skill |
| Coverage-safe test selection | `sfai-preflight` computes `RunSpecifiedTests` |

## Not verified

- Running this plugin side by side with `salesforce-development`: the official plugin needs
  Claude Code ≥ 2.1.222 and the measurement machine had 2.1.90.
- Exact install line for `salesforce-code-quality` (inferred `@salesforce`).
- GA labels for individual Code Analyzer engines (flow, apexguru).

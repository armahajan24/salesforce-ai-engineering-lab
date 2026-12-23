# Official-source research: Salesforce + Claude Code plugin ecosystem (as of 2026-12-16)

Method: WebSearch + WebFetch. developer.salesforce.com returned HTTP 403 to WebFetch for every page tried, so
claims sourced to developer.salesforce.com come from search-engine snippets of those pages (marked "[snippet]").
GitHub (forcedotcom / salesforcecli orgs) and code.claude.com were fetched directly.

---

## HEADLINE FINDINGS (affect the toolkit's design)

1. **The Salesforce DX MCP server (`@salesforce/mcp`) reached END OF LIFE on 2026-11-02.**
   - The repo notice says: "The Salesforce DX local MCP server (@salesforce/mcp) reaches end of life on November 2nd, 2026."
     It also says "This repository was archived by the owner on Nov 2, 2026. It is now read-only."
     https://github.com/salesforcecli/mcp
   - Issue forcedotcom/mcp#46, "End of Life: November 2nd, 2026", was opened 2026-10-05. It says there will be no more maintenance, support or releases.
     It says "Salesforce tooling is now delivered as skills" and points to forcedotcom/sf-skills.
     The forcedotcom/mcp and salesforcecli/mcp repos are archived. The npm package is marked deprecated but can still be installed. Setups pinned to 0.30.15 keep working.
     https://github.com/forcedotcom/mcp/issues/46
   - Code Analyzer's MCP page says MCP support ended in June 2026 and tells users to move to skills [snippet].
     https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/mcp.html
   - Search results say LWC MCP tools were replaced by LWC skills as of August 2026 [snippet; secondary summary, UNVERIFIED wording].
     https://developer.salesforce.com/docs/platform/lwc/guide/mcp-intro.html
   - **Implication:** the toolkit should NOT depend on `@salesforce/mcp`. Section B is kept only for historical/compat reference.

2. **The official plugin is `salesforce-development`**, from the `forcedotcom/sf-skills` marketplace named `salesforce`.
   It is also listed in Anthropic's official marketplace as `salesforce-development@claude-plugins-official`.
   The plugin ships 4 MCP servers of its own, none of which is the DX MCP server. It also has extensive hooks, including a PostToolUse auto-deploy on edits under `force-app/**`.

3. The `forcedotcom/afv-library` URL now serves `forcedotcom/sf-skills`; the page breadcrumbs/title say "forcedotcom/sf-skills", so it was renamed or redirects.
   https://github.com/forcedotcom/afv-library

---

## A. Official Salesforce plugin(s) for Claude Code

### A.1 Marketplace: `forcedotcom/sf-skills`
- Repo: https://github.com/forcedotcom/sf-skills (Apache-2.0). The About text describes it as Salesforce's curated agent-skills collection, "Optimized for Agentforce Vibes, compatible with all AI tools".
- Stability statement in the README: skills and plugins change often and may be renamed, restructured or removed. **The README states no GA-level stability guarantee.** https://github.com/forcedotcom/sf-skills
- Standalone skills install: `npx skills add forcedotcom/sf-skills` (README).
- Marketplace file: `.claude-plugin/marketplace.json`. Marketplace `name` is `"salesforce"`, version 1.0.0, owner Salesforce, with 23 plugins.
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/.claude-plugin/marketplace.json
- Plugins under `plugins/builder/` (https://api.github.com/repos/forcedotcom/sf-skills/contents/plugins/builder):
  agentforce-adlc, commerce-b2b, compute, consumer-goods, dx-devops, dx-isv-partner, dx-org-lifecycle, dx-packaging,
  education-cloud, experience-cms, experience-lwc, experience-react, integration, mobile-development,
  platform-lightning-widgets, platform-observability, platform-trust-security, salesforce-code-quality,
  salesforce-development, salesforce-test-drive, service-engagement, service-itsm, service-omni.
- The top-level `skills/` dir has more than 118 skills. The listing was truncated, so the full count is UNVERIFIED. Examples: dx-apexguru-scan, dx-code-analyzer-run,
  dx-code-analyzer-configure, dx-code-analyzer-custom-rule-create, dx-devops-*, dx-org-*, dx-packaging-*, experience-lwc-*,
  agentforce-*, design-systems-slds-*, automation-flow-generate, ...
  https://api.github.com/repos/forcedotcom/sf-skills/contents/skills

### A.2 Plugin `salesforce-development` (the core one)
Source: https://github.com/forcedotcom/sf-skills/tree/main/plugins/builder/salesforce-development
- `plugin.json`: name `salesforce-development`, displayName "Salesforce Development", **version 2.11.0**, Apache-2.0.
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-development/.claude-plugin/plugin.json
- CHANGELOG: 2.11.0 dated 2026-12-14; 2.10.0 2026-12-04; 2.9.0 2026-11-20; 2.8.0 2026-11-13; 2.7.0 2026-11-06. The earliest entry is 1.10.0, dated 2026-08-05.
  The changelog uses no GA/beta/preview labels. In 2.6.0 the `salesforce-api-context` MCP server was removed and metadata-experts, headless-360 and lsp were added.
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-development/CHANGELOG.md
- **Release status for the Claude Code path: no explicit GA/Beta label found. UNVERIFIED.** Codex support is labeled **Beta** (README).
  The Winter '27 dev guide says the Metadata Grounding MCP server is **Beta** [snippet]: https://developer.salesforce.com/blogs/2026/10/developers-guide-to-the-winter-27-release
- Prerequisites (README): Claude Code >= 2.1.222, Node.js LTS, Salesforce CLI `sf`, Python 3.8+.
  The developer.salesforce.com install guide says the same [snippet]: https://developer.salesforce.com/docs/platform/salesforce-skills-plugins/guide/install-salesforce-development.html
- Install (README, https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-development/README.md):
  ```
  sf org login web --alias my-org --set-default
  # Official Anthropic marketplace (pre-registered; may lag):
  /plugin install salesforce-development@claude-plugins-official
  # Salesforce marketplace (latest):
  /plugin marketplace add forcedotcom/sf-skills
  /plugin install salesforce-development@salesforce
  # optional
  /salesforce-development:setup
  # update
  /plugin marketplace update salesforce
  /plugin update salesforce-development@salesforce
  ```
  The docs warn to keep only one enabled copy at a time, because the official marketplace may list an older version [snippet, install guide above].
- **Skills (36, per the README):**
  - platform-capability-search, platform-environment-validate, dx-project-create, dx-org-manage
  - platform-apex-generate, platform-apex-anonymous-run, platform-apex-test-generate, platform-apex-test-run, platform-apex-logs-debug
  - automation-flow-generate
  - platform-custom-object-generate, platform-custom-field-generate, platform-custom-metadata-type-generate,
    platform-custom-setting-generate, platform-custom-application-generate, platform-custom-tab-generate,
    platform-custom-report-type-generate, platform-list-view-generate, platform-value-set-generate,
    platform-validation-rule-generate, platform-flexipage-generate, platform-lightning-app-coordinate
  - platform-data-manage, platform-soql-query, platform-data-and-tooling-api-context-get
  - platform-metadata-discovery-get, platform-metadata-grounding-get
  - platform-metadata-deploy, platform-metadata-retrieve, platform-manifest-generate, platform-metadata-api-context-get, platform-destructive-deploy
  - platform-permission-set-generate, platform-sharing-owd-configure, platform-sharing-rules-generate
  - platform-report-generate, platform-lsp-integrate, platform-headless-360-integrate
  - These four are plugin-only: platform-capability-search, platform-environment-validate, platform-lsp-integrate, platform-destructive-deploy.
  - The README says the Code Analyzer skills, platform-architecture-analyze and the architecture-review agent are NOT in this plugin. They live in `salesforce-code-quality`.
- **Agent:** `agents/salesforce-dev.md` (name salesforce-dev; tools Read, Write, Edit, Bash, Glob, Grep, Skill). It routes in this order: skills first, then `sf` CLI with `--json`, then direct API as a last resort. It gates production and destructive operations.
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-development/agents/salesforce-dev.md
- **Commands:** /salesforce-development:{discover, plugin-install, plugin-recommendations, telemetry, setup, status, org,
  login, logout, set-default, project, reset-source-tracking, welcome, feedback}
- **userConfig:** ui_mode (full|plain|off); skills_first (enforce|advisory|off, overridden by env `SF_PLUGIN_SKILLS_FIRST`);
  plugin_match_sensitivity (off|low|standard|high); headless_360_enabled (bool, default false).
- **Hooks (inline in plugin.json, not hooks/hooks.json, which 404s):**
  - SessionStart: `sf-context detect`, telemetry.
  - PreToolUse matcher `Bash`, with `if` rules:
    - `sf *` gets a cli-update-notice.
    - `sf project deploy *` and `sf project delete *` get verify-org.
    - `sf project deploy start*` and `quick*` get `sf-deploy-gate prod-check`.
    - `sf project delete*` gets `sf-deploy-gate destructive`.
    - deploy start and validate get `bin/lsp-precheck`.
    - `sf apex run *`, `sf project retrieve *`, `sf data *`, `sf project generate manifest *`, `sf org create *`, `sfdx *` and `sf force:*` get skills-first-advisory.
    - `sf project generate*` and `sf template generate project*` get scaffold-gate.
  - Other PreToolUse matchers:
    - `PowerShell`: skills-first-advisory.
    - `Edit|Write|MultiEdit`: skills-first-advisory.
    - `Skill`: dispatch recording plus telemetry.
    - `Task|Agent`: telemetry.
  - UserPromptSubmit and UserPromptExpansion: `prompt-dispatch`.
  - PostToolUse:
    - Bash: post-bash.
    - **`Edit|Write|MultiEdit` with `if` `Edit(force-app/**)` / `Write(force-app/**)` / `MultiEdit(force-app/**)`: `sf-deploy-gate auto-deploy`.**
    - Skill: resolution-trace.
    - AskUserQuestion: post-ask-question.
    - `mcp__.*`: telemetry.
  - PostToolUseFailure: deploy and test failure handlers, plus telemetry.
  - StopFailure, SessionEnd and Stop: telemetry flush and feedback-nudge.
- **MCP servers (`.mcp.json`):** all stdio via node and `${CLAUDE_PLUGIN_ROOT}`:
  - `salesforce-metadata-experts` and `salesforce-metadata-grounding`, both run through `scripts/sf-mcp-proxy.bundled.js`.
  - `salesforce-headless-360`: opt-in through `SF_HEADLESS_360_ENABLED=${user_config.headless_360_enabled}`, off by default.
  - `salesforce-lsp`: `bin/sf-lsp-host.bundled.js`, the Apex/SOQL language servers.
  - **Per the README, none of these is `@salesforce/mcp`.**
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-development/.mcp.json
- Top-level dirs: .claude-plugin, .codex-plugin, .mcp.json, agents, bin, catalog, codex-commands, commands, docs, hooks, scripts, skills, vendor.

### A.3 Plugin `salesforce-code-quality`
- plugin.json: version **0.3.0**. Its description lists engines "PMD, ESLint, CPD, RetireJS, Flow, SFGE, ApexGuru", plus custom Regex/PMD/ESLint rules and a Well-Architected review.
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-code-quality/.claude-plugin/plugin.json
- Skills: dx-code-analyzer-configure, dx-code-analyzer-custom-rule-create, dx-code-analyzer-run, platform-architecture-analyze.
- Agent: `architecture-review` (tools Read, Bash, Glob, Grep, Skill; read-only).
  - Scores the Well-Architected pillars: Trusted (Secure/Compliant/Reliable), Easy (Intentional/Automated/Engaging) and Adaptable (Resilient/Composable).
  - Reports findings with file:line evidence.
  https://raw.githubusercontent.com/forcedotcom/sf-skills/main/plugins/builder/salesforce-code-quality/agents/architecture-review.md
- No hooks and no .mcp.json in this plugin (dir listing: .claude-plugin, .codex-plugin, CHANGELOG.md, agents, scripts, skills).
- Install command (inferred from the marketplace name, not seen verbatim): `/plugin install salesforce-code-quality@salesforce`. UNVERIFIED literal.

### A.4 Other names
- "Agentforce Vibes": Salesforce's own IDE/agent product. Code Analyzer docs say Agentforce Vibes 2.0 has the skills preinstalled [snippet].
  It is NOT a Claude Code plugin. https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/skills.html
- "afv-library": now serves forcedotcom/sf-skills (see headline 3).
- Docs hub [snippets only, 403 on fetch]:
  - https://developer.salesforce.com/docs/platform/salesforce-skills-plugins/guide/overview.html
  - https://developer.salesforce.com/docs/platform/salesforce-skills-plugins/guide/salesforce-development-overview.html
  - https://developer.salesforce.com/docs/platform/salesforce-skills-plugins/guide/salesforce-development-mcp-servers.html
  - Blog (title only, 403): https://developer.salesforce.com/blogs/2026/08/headless-development-with-skills-and-a-claude-code-plugin

---

## B. Salesforce DX MCP Server (`@salesforce/mcp`): END OF LIFE 2026-11-02

Source: https://raw.githubusercontent.com/salesforcecli/mcp/main/README.md (repo archived/read-only)
- Status: EOL 2026-11-02, repo archived (see headline 1). Before EOL, docs labelled the server Beta in places [snippet: Summer '26 dev guide].
  https://developer.salesforce.com/blogs/2026/06/the-salesforce-developers-guide-to-the-summer-26-release
- Claude Code config example from the README (`.mcp.json`):
  ```json
  {"mcpServers":{"Salesforce DX":{"command":"npx","args":["-y","@salesforce/mcp","--orgs","DEFAULT_TARGET_ORG",
   "--toolsets","orgs,metadata,data,users","--tools","run_apex_test","--allow-non-ga-tools"]}}}
  ```
- Flags:
  - `--orgs` (required): `ALLOW_ALL_ORGS`, `DEFAULT_TARGET_ORG`, `DEFAULT_TARGET_DEV_HUB`, or a username/alias. Resolved on every call.
  - `--toolsets`: comma-separated list, or `all` (not recommended, 60+ tools).
  - `--tools`: individual tools; combines with toolsets.
  - `--allow-non-ga-tools`: by default only GA tools load.
  - `--dynamic-tools`: experimental.
  - `--debug`.
  - `--no-telemetry`.
- Toolsets: aura-experts, code-analysis, core (always on), data, devops, enrichment, experts-validation, lwc-experts,
  metadata, mobile, mobile-core, orgs, scale-products, testing, users.
- Tools. GA unless marked NON-GA:
  - core: get_username, resume_tool_operation
  - data: run_soql_query
  - metadata: deploy_metadata, retrieve_metadata
  - testing: run_apex_test, run_agent_test
  - users: assign_permission_set
  - orgs: list_all_orgs (GA); create_org_snapshot, create_scratch_org, delete_org, open_org (NON-GA)
  - code-analysis: run_code_analyzer, list_code_analyzer_rules, describe_code_analyzer_rule, query_code_analyzer_results (GA);
    create-custom-rule, generate_xpath_prompt (NON-GA)
  - scale-products: scan_apex_class_for_antipatterns (GA)
  - enrichment: enrich_metadata (NON-GA)
  - aura-experts: create_aura_blueprint_draft, enhance_aura_blueprint_draft, orchestrate_aura_migration, transition_prd_to_lwc (GA)
  - experts-validation: validate_and_optimize, score_issues (GA)
  - devops (all GA): list_devops_center_projects, list_devops_center_work_items, create_devops_center_work_item,
    checkout_/commit_/promote_devops_center_work_item, update_devops_center_work_item_status, create_devops_center_pull_request,
    check_devops_center_commit_status, detect_/resolve_devops_center_merge_conflict, resolve_devops_center_deployment_failure
  - lwc-experts: about 40 tools; most GA. NON-GA: explore_slds_blueprints, guide_slds_blueprints, guide_utam_generation,
    guide_slds_styling, explore_slds_styling, orchestrate_lwc_slds2_uplift
  - mobile / mobile-core: create_mobile_lwc_* and get_mobile_lwc_offline_* (GA; create_mobile_lwc_payments unmarked)
- Code Analyzer MCP tools supported the engines pmd, eslint, retire-js, cpd and regex. They did NOT support sfge or flow [snippet].
  https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/mcp.html

---

## C. Claude Code plugin format (code.claude.com)

### Layout and manifest. Source: https://code.claude.com/docs/en/plugins-reference (manifest reference)
- `.claude-plugin/plugin.json` is OPTIONAL. Without it, components load from the standard layout and the name comes from the marketplace entry or directory.
  **`name` is the only required key** (kebab-case; no spaces, `@`, `:` or path separators).
  `claude plugin validate` warns if `version`, `description` or `author` is missing.
- Reserved plugin names:
  - Error: names starting with `claude-`, `anthropic-`, `anthropics-` or `cc-plugin-`, and names putting "official" next to claude/anthropic.
  - Warning: any name containing "claude" or "anthropic" as a whole word.
  - (`salesforce-ai-engineering-toolkit` is OK.)
- Fields:
  - Metadata: `$schema`, name, displayName, version, description, author{name (required), email, url}, homepage, repository, license, keywords, metadata.
  - Directory listing: icon, documentationUrl, supportUrl, privacyPolicyUrl, termsOfServiceUrl.
  - Behaviour: defaultEnabled, engines{"claude-code": semver} (v2.1.323+), dependencies, network{hosts} (v2.1.328+), userConfig, types, channels.
  - Components: skills, commands, agents, hooks, mcpServers, lspServers, outputStyles, workflows.
  - experimental: themes, monitors, evals.
- Unknown top-level fields are stripped and reported as warnings by validate.
- Paths must start with `./` and must not contain `..` or point outside the plugin root.
  - `commands`, `agents` and `outputStyles` REPLACE their default dirs.
  - `skills` ADDS to the default `skills/`.
  - `hooks`, `mcpServers` and `lspServers` MERGE with hooks/hooks.json, .mcp.json and .lsp.json.
- `agents` entries must be `.md` files; directories are not accepted.
- Standard layout:
  ```
  plugin/
  ├── .claude-plugin/plugin.json
  ├── skills/<name>/SKILL.md
  ├── commands/*.md          (prefer skills/ for new plugins)
  ├── agents/*.md
  ├── hooks/hooks.json       (file must wrap the event map in a top-level "hooks" key)
  ├── .mcp.json
  ├── .lsp.json
  ├── output-styles/, workflows/, themes/, monitors/monitors.json
  ├── bin/                   (on Bash PATH while enabled; claude.ai/Cowork won't install plugins that have bin/)
  └── scripts/
  ```
  A `CLAUDE.md` at the plugin root is NOT loaded, and validate warns about it.
- Env vars:
  - `${CLAUDE_PLUGIN_ROOT}` is the installed version dir. Do not write state there; it changes on update.
  - `${CLAUDE_PLUGIN_DATA}` is `~/.claude/plugins/data/<id>/` and persists across updates.
  - `${CLAUDE_PROJECT_DIR}` is the project root.
  - They resolve in hook `command`/`args`, in MCP stdio `command`/`args`/`env`, in LSP fields and in skill/agent/command markdown bodies.
  - Hooks and MCP stdio servers also get them exported as env vars.
  - **They are NOT in the env of commands Claude runs via the Bash tool.**
  - Quote them in shell-form hooks (`"\"${CLAUDE_PLUGIN_ROOT}\"/scripts/x.sh"`), or use exec form with `args`.
  - On Windows the paths use forward slashes, except in exec-form and PowerShell hooks.
- userConfig values are referenced as `${user_config.KEY}` (MCP/LSP/exec-form args/skill content) or the env var `CLAUDE_PLUGIN_OPTION_<KEY>` in hooks. Shell-form hook commands reject `${user_config.*}`.

### Marketplace. Source: https://code.claude.com/docs/en/plugins/marketplace-reference.md
- File: `<root>/.claude-plugin/marketplace.json`. Required: `name`, `owner` (`owner.name` required; email/url optional) and `plugins`.
  Optional: `$schema`, description (warned if missing), version, metadata.pluginRoot, forceRemoveDeletedPlugins, allowCrossMarketplaceDependenciesOn, renames.
- Plugin entry: required `name` and `source`. Optional: description, version, category, tags, strict (default true), relevance, dependencies, engines, defaultEnabled, displayName, metadata, headers, headersHelper, plus any plugin.json field.
- Source types:
  - Relative `"./plugins/x"` (must start with `./`; `"."` means the root itself).
  - `{"source":"github","repo":"owner/repo","ref","sha"}`
  - `{"source":"url","url":"https://...git"}`
  - `{"source":"git-subdir","url","path"}`
  - `{"source":"npm","package","version","registry"}`
  - `{"source":"archive","url","sha256"}`
  - `{"source":"command","command","timeout","mode"}`
- Reserved marketplace names include claude-plugins-official, claude-code-plugins, anthropic-*, `inline` (used for --plugin-dir), builtin, skills-dir, synced, and names starting with claudeai-.
- Minimal example:
  ```json
  {"name":"my-marketplace","owner":{"name":"Me"},"plugins":[{"name":"my-plugin","source":"./plugins/my-plugin"}]}
  ```
  (The plugin lives at `<root>/plugins/my-plugin`. If the plugin IS the repo root, use `"source": "./"`.)

### CLI. Source: https://code.claude.com/docs/en/plugins/cli-reference.md
- `claude plugin validate <path> [--strict] [--json]`: exit 0 means passed (possibly with warnings); exit 1 means failed. It accepts a plugin dir, a marketplace root, or a manifest file.
- `claude plugin marketplace add <source> [--scope user|project|local] [--sparse ...]`. `<source>` can be owner/repo, a git URL, a URL to marketplace.json, or `./path` (directory) or a `.json` file.
- `claude plugin install <plugin>@<marketplace> [-s user|project|local]`. Non-TTY installs need `-y` in some cases (command sources).
- `claude plugin uninstall|enable|disable|update <plugin> [-s scope]`; `claude plugin list [--json]`; `claude plugin details`.
- Also: `claude plugin init`, `claude plugin tag`, `claude plugin eval`, `claude plugin marketplace list|remove|update`.
- In a session: `/plugin` and `/reload-plugins`.
- `claude --plugin-dir ./my-plugin` (repeatable; accepts a dir or .zip) loads a plugin for one session as `<name>@inline`, and it takes precedence over an installed copy.

### Hooks. Source: https://code.claude.com/docs/en/hooks
- Events: SessionStart, Setup, UserPromptSubmit, UserPromptExpansion, PreSkillShellCommand, PreToolUse,
  PermissionRequest, PermissionDenied, PostToolUse, PostToolUseFailure, PostToolBatch, Notification, MessageDisplay,
  SubagentStart, SubagentStop, TaskCreated, TaskCompleted, Stop, StopFailure, Interrupt, TeammateIdle,
  InstructionsLoaded, ConfigChange, CwdChanged, DirectoryAdded, FileChanged, WorktreeCreate, WorktreeRemove,
  PreCompact, PostCompact, PreModelSwitch, PostModelSwitch, Elicitation, ElicitationResult, SessionEnd.
- Common stdin JSON: session_id, prompt_id, transcript_path, cwd, scratchpad_dir, permission_mode, effort{level},
  hook_event_name, plus agent_id and agent_type inside subagents.
- PreToolUse adds `tool_name`, `tool_input` and `tool_use_id`.
  - Write: tool_input.file_path (absolute; backslashes on Windows) and content.
  - Edit: file_path, old_string, new_string, replace_all.
  - Read: file_path, offset, limit.
  - Bash: command, description, timeout, run_in_background.
  - MultiEdit: no section found in the fetched content (UNVERIFIED).
- PostToolUse adds `tool_response` (e.g. Write → `{"filePath":..., "type":"create"}`) and an optional duration_ms.
- Exit codes:
  - 0: success. JSON on stdout is applied. Plain stdout becomes context only for UserPromptSubmit, UserPromptExpansion, SessionStart and PostModelSwitch.
  - **2: blocking error; stderr is the reason.** In PreToolUse the tool call is blocked and stderr is shown to Claude. In PostToolUse it can't block, but stderr is shown to Claude.
  - Other codes: non-blocking error (unless `onFailure: "block"`, v2.1.295+). "exit 1 ... is non-blocking. Use exit 2 to enforce a policy."
- JSON output:
  - Universal: continue, stopReason, suppressOutput, systemMessage.
  - PreToolUse: `hookSpecificOutput{hookEventName:"PreToolUse", permissionDecision: allow|deny|ask|defer, permissionDecisionReason, updatedInput, additionalContext}`. Precedence is deny > defer > ask > allow.
  - PostToolUse: top-level `decision:"block"` + `reason`; `hookSpecificOutput.additionalContext` (capped at 10,000 chars); updatedToolOutput.
- Matcher: `*`, `""` or omitted means all. A list like `Edit|Write` matches exactly. Any other character makes it a JS regex (`mcp__.*`).
- `if` takes a single permission-rule (e.g. `"Bash(git *)"`, `"Edit(*.ts)"`). It only applies on PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied and PreSkillShellCommand.
- Command hook fields: type, command, args (exec form, no shell), shell (bash|powershell), timeout (seconds; default 600), async, asyncRewake, onFailure, statusMessage, once, if.

### SKILL.md frontmatter. Source: https://code.claude.com/docs/en/skills
- Every field is optional; `description` is recommended. Fields: name (defaults to the dir name), description, when_to_use, argument-hint, arguments,
  disable-model-invocation, user-invocable, allowed-tools, disallowed-tools, model, effort, context (`fork`), agent, background,
  hooks, paths, shell, metadata, license, compatibility.
- description plus when_to_use is truncated at 1,536 chars in the listing. Keep SKILL.md under 500 lines.
- Substitutions: $ARGUMENTS, $N, ${CLAUDE_SKILL_DIR}, ${CLAUDE_PROJECT_DIR}, ${CLAUDE_SESSION_ID}, ${CLAUDE_PLUGIN_ROOT}, ${CLAUDE_PLUGIN_DATA}.
- Plugin skills are namespaced `/plugin-name:skill-name`.
- Outside Claude Code (API/claude.ai), only name, description, license, compatibility, metadata and allowed-tools are allowed.

### Subagent frontmatter. Source: https://code.claude.com/docs/en/sub-agents
- Required: `name` (≤256 chars, no `:`) and `description`.
- Optional: tools, disallowedTools, model (sonnet|opus|haiku|fable|full ID|inherit), permissionMode, maxTurns, skills, mcpServers, hooks, memory (user|project|local), background, effort, isolation (worktree), color, initialPrompt.
- **Plugin subagents ignore `hooks`, `mcpServers`, `permissionMode` (and `initialPrompt`).** Ship hooks in hooks/hooks.json and MCP servers in .mcp.json instead.

---

## D. Salesforce Code Analyzer v5

- v5 was announced GA on 2025-05-13. The announcement says "2 new engines: Flow Scanner & Regex Scanner". https://github.com/forcedotcom/code-analyzer/discussions/1801
- Current plugin: `@salesforce/plugin-code-analyzer` **5.17.0** (package.json on main). https://raw.githubusercontent.com/forcedotcom/code-analyzer/main/package.json
- Engine packages in code-analyzer-core: apexguru, eslint, eslint8, flow, pmd, regex, retirejs, sfge and **uibundle**.
  https://api.github.com/repos/forcedotcom/code-analyzer-core/contents/packages
- Engine short names (CLI): pmd, cpd, eslint, regex, retire-js, sfge, **flow**, apexguru.
  - The engines page says the engines come pre-bundled and enabled by default [snippet]: https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/engines.html
  - CPD is implemented inside the pmd engine package (inferred from the absence of a separate cpd package; UNVERIFIED).
  - The `uibundle` engine short name and status are UNVERIFIED.
- **Flow engine: EXISTS.** It is called "Flow Scanner", short name `flow`, renamed from `flowtest` in v5.6.1. It needs Python ≥ 3.10.0 (`python_command` config) [snippet].
  It shipped as part of the v5 GA. No separate beta label found for it, so treat it as GA with v5, but an engine-specific GA label is UNVERIFIED.
  https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/engine-flow.html
- ApexGuru engine: native integration since v5.16.0 (Aug 2026). It needs `--target-org` and an org with ApexGuru activated [snippet; GA/beta label UNVERIFIED].
  https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/release-notes.html
- SFGE, PMD and CPD need JDK 11+ [snippet].
- `sf code-analyzer run` flags (source: https://raw.githubusercontent.com/forcedotcom/code-analyzer/main/messages/run-command.md; no short-char aliases are defined in this messages file, so they are UNVERIFIED):
  - `--workspace` (default `.`; repeatable).
  - `--target` (a subset inside the workspace; repeatable; file, folder or glob).
  - `--target-org` (for remote engines such as ApexGuru).
  - `--rule-selector`: engine, severity, rule name or tag. `:` means AND, `,` means OR, `()` groups. Repeatable (OR). Default `Recommended`. Examples: `pmd:(Performance,Security):2`, `all`, `eslint:Recommended`.
  - `--severity-threshold`: exit non-zero if any violation is at or above this severity (number or name such as "High").
  - `--config-file` (default `./code-analyzer.yml` / `.yaml` auto-detected).
  - `--view table|detail`.
  - `--output-file`: `.csv`, `.html`/`.htm`, `.json`, `.sarif`/`.sarif.json` or `.xml`. Repeatable; the parent folder must exist; existing files are overwritten.
  - `--include-fixes`, `--include-suggestions`, `--no-suppressions` (markers `code-analyzer-suppress`, `-suppress-line`, `-suppress-next-line`).
  - Default is equivalent to `--rule-selector Recommended --workspace . --target . --view table --config-file ./code-analyzer.yml`.
- Other commands (messages dir): `code-analyzer rules`, `code-analyzer config`, and an AST-dump command (flags --file, --language apex|visualforce|html|xml|javascript, --format, --output-file). The exact AST-dump command id is UNVERIFIED.
- The VS Code extension and Code Analyzer v4 are marked Retired [snippet].
- Skills replacing MCP: dx-code-analyzer-run, dx-code-analyzer-configure, dx-code-analyzer-custom-rule-create [snippet + repo listing].
  https://developer.salesforce.com/docs/platform/salesforce-code-analyzer/guide/skills.html

---

## UNVERIFIED / could not confirm
- GA/Beta status of the `salesforce-development` plugin for Claude Code. developer.salesforce.com pages returned 403, and the README and CHANGELOG carry no label.
- GA/Beta status of the plugin's MCP servers (metadata-experts, headless-360, lsp). Metadata Grounding is Beta per a Winter '27 snippet only.
- The exact full list of skills in sf-skills/skills (more than 118 entries; the listing was truncated).
- Contents of the Aug 2026 blog "headless development with skills and a claude code plugin" (403).
- An engine-specific GA label for the Flow Scanner and ApexGuru engines, and the `uibundle` engine.
- Short flag aliases for `sf code-analyzer run`.
- The literal install command for salesforce-code-quality. `@salesforce` is inferred from the marketplace name.
- MultiEdit tool_input field names in hook docs.

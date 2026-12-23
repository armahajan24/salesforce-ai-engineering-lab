# Salesforce AI Engineering Toolkit

A Claude Code plugin that puts **deterministic guard rails** around AI-assisted Salesforce
development. Part of the *Salesforce AI Engineering Lab* series.

It **complements** Salesforce's official `salesforce-development` plugin
([forcedotcom/sf-skills](https://github.com/forcedotcom/sf-skills)) rather than duplicating it.
The official plugin generates metadata, deploys, and gates production. This toolkit adds what
the official one does not ship:

| Capability | What it does | How |
|---|---|---|
| **Analyzer feedback in the edit loop** | Every Apex / LWC / Flow / permission-set file Claude writes is analyzed (≈0.3 ms per class; ≈1 s per hook call including Node start-up on Windows, measured); MEDIUM+ findings go straight back to the model, which fixes them in the same turn | `PostToolUse` hook → zero-dependency Node analyzers |
| **Org allowlist guard** | Blocks `sf` commands that target an org outside the project allowlist, rely on the implicit default org, change the default org, or run `RunLocalTests` on shared orgs | `PreToolUse(Bash)` hook + `.sfai.json` |
| **Local metadata impact analysis** | "What breaks if I delete `Account.Tier__c`?" across Apex, Flow, LWC, layouts, permission sets, with a risk rating and explicit blind spots | `sfai-impact` |
| **Deployment preflight** | Missing `-meta.xml`, API-version drift, classes without tests, and the exact `RunSpecifiedTests` command | `sfai-preflight` |
| **Agentforce action checks** | `@InvocableMethod` / `@InvocableVariable` without descriptions, which the agent planner depends on | Apex analyzer rules |
| **9 skills, 6 scoped subagents** | Apex, LWC, Flow, testing, security, architecture, metadata impact, Agentforce, deployment; read-only reviewers have no Write/Edit tools | `skills/`, `agents/` |

Everything deterministic runs with **Node ≥ 18 only**: no Java, no Python, no network, no org.

## Measured, not estimated

All numbers below come from files committed in this repo. See [docs/RESULTS.md](docs/RESULTS.md).

- **Regression tests:** `npm test` → 99/99 pass (Node 23.6.1, Windows 11). Fixtures mark every seeded
  defect inline, and tests require an *exact* match: no missed defects and no false positives.
- **Real org, check-only deploy:** a deliberately defective Apex class **compiles**, then fails its
  200-record test with `System.LimitException: Too many SOQL queries: 101`. The analyzer flags the
  same class (3 HIGH) before any deploy. The fixed version passes 3/3 tests with 100%
  line coverage and was deployed for real to a Developer Edition org.
- **vs Salesforce Code Analyzer** (v5, Recommended rules) on the same 45 seeded defects: Code
  Analyzer flags 25 with an equivalent rule. The toolkit flags 45, *but the fixtures were written
  for it*, so that number is not a fair recall comparison. What it does show is the defect classes
  Code Analyzer's defaults miss: Agentforce descriptions, indirect SOQL/DML in loops, permission
  sets, literal credentials/endpoints, test assertions.
- **Benchmark (generic Claude vs Claude + toolkit):** not run: standalone claude CLI not logged in.
  The harness, hidden acceptance tests and exact re-run commands are in [benchmarks/README.md](benchmarks/README.md);
  status in [docs/RESULTS.md](docs/RESULTS.md). No benchmark numbers are claimed.

## Install

```bash
# from a clone
claude plugin marketplace add ./salesforce-ai-engineering-lab
claude plugin install sf-ai-toolkit@salesforce-ai-engineering-lab

# or just for one session
claude --plugin-dir ./salesforce-ai-engineering-lab/packages/engineering-toolkit/plugins/sf-ai-toolkit
```

Then add a `.sfai.json` to your SFDX project root:

```json
{ "allowedOrgs": ["MyDevOrg"], "blockRunAllTests": true }
```

Full guide, including side-by-side use with the official plugin: [docs/INSTALL.md](docs/INSTALL.md).

## Use the analyzers without Claude

```bash
node plugins/sf-ai-toolkit/bin/sfai-scan.js force-app --fail-on HIGH      # CI gate
node plugins/sf-ai-toolkit/bin/sfai-impact.js Account.Customer_Tier__c --project .
node plugins/sf-ai-toolkit/bin/sfai-preflight.js --project .
```

## Repository map

```
../../.claude-plugin/marketplace.json  the lab's single marketplace (one plugin)
plugins/sf-ai-toolkit/               the plugin: skills/ agents/ hooks/ bin/ lib/
tests/                               99 regression tests + seeded-defect fixtures
validation/                          real-org validation projects + sanitized evidence
benchmarks/                          tasks, hidden acceptance tests, runner, scorer, raw results
docs/                                architecture, install, security, results, experiment log, limits
linkedin-content/                    posts, carousel, demo scripts, diagrams
```

## Docs

[Architecture](docs/ARCHITECTURE.md) · [Install](docs/INSTALL.md) · [Analyzer rules](docs/ANALYZER-RULES.md) ·
[Relationship to official Salesforce tooling](docs/OFFICIAL-TOOLING.md) · [Consolidation](docs/CONSOLIDATION.md) ·
[Security & privacy](docs/SECURITY-AND-PRIVACY.md) · [Results](docs/RESULTS.md) ·
[AI experiment log](docs/AI-EXPERIMENT-LOG.md) · [Known limitations](docs/KNOWN-LIMITATIONS.md) ·
[Reuse in other projects](docs/REUSE.md)

## License

MIT, see [LICENSE](LICENSE). The Flow skill and analyzer are ported from the author's
`salesforce-flow-skill` (MIT). Not affiliated with or endorsed by Salesforce or Anthropic.

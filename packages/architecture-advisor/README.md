# salesforce-ai-architecture-advisor

A Claude Code architecture assistant for Salesforce that reads an org's metadata (read-only), writes
an architecture design for a business requirement, and then **checks every component the design names
against the real metadata**, flagging anything invented.

Part of the *Salesforce AI Engineering Lab* series: working code, real runs, honest results.

## What it does

```mermaid
flowchart LR
    R[Business requirement] --> A
    M[(Metadata: fixture folder<br/>or read-only org retrieve)] --> D[discover.mjs<br/>inventory + dependency graph]
    D --> A[Claude + advisor skill]
    A --> X[Design: options, ADR, Mermaid ERD,<br/>security model, Flow vs Apex, impact,<br/>integration, tests, deployment<br/>+ JSON component manifest]
    X --> V[validate-design.mjs]
    D --> V
    V --> Out[Hallucinated / conflicting / duplicate components,<br/>ERD check, impact recall, Flow-vs-Apex baseline]
```

- **Discovery, read-only**: `sf project retrieve start`, `sf org list metadata`, `sf sobject describe`,
  Tooling API `MetadataComponentDependency`. A shared allowlist policy enforces it twice: as a Claude Code
  `PreToolUse` hook and inside the only module that spawns `sf`. No deploys, no data writes, no default org.
- **Design**: Claude Code skill + output contract, 3 subagents, 4 slash commands, and a headless runner.
- **Validation**: deterministic Node scripts, zero dependencies, 27 unit tests.
- **Two synthetic orgs** with the same business and opposite styles: `fixtures/apex-heavy-org`
  (trigger framework, services, Queueable, Batch) and `fixtures/flow-heavy-org` (record-triggered,
  scheduled and platform-event Flows), with deliberately different field names.

## Results (measured, 14 runs, 2026-12-16)

| | Grounded (10 runs) | Ungrounded (4 runs) |
|---|---|---|
| "Existing" component claims | 206 | 28 |
| Hallucinated | **0** | **0** |
| Declared new but already existed | 0 | **8** |
| Impact recall vs dependency graph (REQ-001) | 100% | **0%** |
| New components proposed per run | 15.5 | 33.5 |

Same requirement, two orgs: the Apex-first org got an Apex design 3/3 times; the Flow-first org kept the
logic in Flow and added Apex only for the retrying callout 3/3 times.

Read [docs/ACTUAL-RESULTS.md](docs/ACTUAL-RESULTS.md) before quoting any of this: runs used the Claude Code
subagent harness with Sonnet, not `claude -p` (the CLI was not logged in on the build machine), dollar
cost was not recorded, and samples are 1-3 runs per condition.

## Quick start

```bash
npm test
node scripts/discover.mjs --source fixtures/flow-heavy-org --out .tmp/flow
node scripts/validate-design.mjs test/designs/apex-hallucinated.md --source fixtures/apex-heavy-org --other flow-heavy-org=fixtures/flow-heavy-org
```

Then generate a design (needs a logged-in Claude Code CLI):

```bash
node scripts/advise.mjs --requirement requirements/REQ-001-platinum-sla-escalation.md --target fixtures/apex-heavy-org --mode grounded --run-id demo-01 --model sonnet
```

Full instructions, including your own org: [docs/SETUP.md](docs/SETUP.md).

## Repository map

| Path | What |
|---|---|
| `src/lib/` | inventory parser, dependency graph, read-only policy, resolver, validator, Flow-vs-Apex baseline |
| `scripts/` | `discover`, `validate-design`, `advise`, `reevaluate-all`, `summarize-runs`, `compare-fixtures`, `compare-dependencies`, `snapshot-standard-schema` |
| `.claude/` | skills, subagents, slash commands, read-only hook, permission deny list |
| `fixtures/` | two synthetic SFDX orgs |
| `requirements/` | REQ-001 (SLA escalation), REQ-002 (tier sync to ERP), REQ-003 (stale opportunity follow-up, used on the real org) |
| `experiments/` | every run: prompt, design, validation, usage; `RESULTS.md`; comparisons; failed attempts |
| `docs/` | architecture, setup, security, experiment log, results, limitations, Flow-vs-Apex rules, examples |
| `linkedin-content/` | posts, carousel outline, diagrams, reproduction steps |

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Setup and reproduction](docs/SETUP.md)
- [Examples](docs/EXAMPLES.md)
- [Security and privacy (read-only access model)](docs/SECURITY-AND-PRIVACY.md)
- [AI experiment log](docs/EXPERIMENT-LOG.md)
- [Actual results](docs/ACTUAL-RESULTS.md)
- [Known limitations](docs/KNOWN-LIMITATIONS.md)
- [Flow vs Apex baseline](docs/FLOW-VS-APEX.md)

## License

MIT. All fixtures, requirements and business scenarios are synthetic.

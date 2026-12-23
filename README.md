# Salesforce AI Engineering Lab

Tools and measured experiments for one question: **what has to surround an AI model before you can trust it with Salesforce work?**

The lab covers the whole path. An advisor checks that a design names only components that exist. A toolkit
analyzes code and blocks commands against the wrong org. A testing framework measures whether tests catch
real defects. A headless layer lets an assistant read Salesforce and propose changes that a person approves.

A study project on a personal Developer Edition org with synthetic data. It is not a product and not an official
Salesforce or Anthropic project.

## The flagship: one requirement through every module

[REQ-101](salesforce/requirements/REQ-101-service-requests.md) asks for internal service requests with an AI
assistant. `npm run demo` takes it through the lifecycle and records evidence for each step.

```mermaid
flowchart LR
  R[Requirement] --> D[Discover metadata]
  D --> A[Grounded design<br/>and ADR]
  A --> I[Apex, Flow, LWC,<br/>permissions]
  I --> S[Static analysis<br/>and preflight]
  S --> T[Tests and<br/>seeded defects]
  T --> V[Check-only validation<br/>in a dev org]
  V --> P[Pull request text]
  P --> M[MCP server<br/>and web app]
  M --> H{Person approves?}
  H -- yes --> W[Audited write]
  H -- no --> N[Nothing changes]
  subgraph advisor [architecture-advisor]
    D
    A
  end
  subgraph toolkit [engineering-toolkit]
    S
    V
  end
  subgraph testing [testing-framework]
    T
  end
  subgraph headless [headless-ai]
    M
    H
    W
  end
```

## Modules

| Module | What it does | Use it alone |
|---|---|---|
| [engineering-toolkit](packages/engineering-toolkit/) | Claude Code plugin: 9 skills, 6 subagents, analyzers for Apex, LWC, Flow and permissions, an org guard, impact and preflight checks | Install the plugin; no npm install needed |
| [testing-framework](packages/testing-framework/) | Ten planted defects, mutation tests, strict stubs, Agentforce evals, and a harness to compare Claude setups | `npm test --workspace salesforce-ai-testing-framework` |
| [architecture-advisor](packages/architecture-advisor/) | Read-only discovery, design contract, and a validator that finds invented components | `node scripts/validate-design.mjs` |
| [headless-ai](packages/headless-ai/) | MCP server, tool layer, approval and audit for reading and updating Salesforce without its UI | `npm run mcp` |
| [demo-portal](apps/demo-portal/) | React chat and approval screen for headless-ai | `npm run web` |
| [shared](packages/shared/) | sf CLI runner, lab configuration, privacy scan | Used by the others |
| [salesforce](salesforce/) | The flagship app: object, Flow, Apex, LWC, sharing, permission sets | A normal SFDX project |

How they fit together and why: [docs/architecture](docs/architecture/README.md).

## Quick start

Needs Node.js 22 or later. An org and a model are optional.

```bash
git clone https://github.com/armahajan24/salesforce-ai-engineering-lab
cd salesforce-ai-engineering-lab
npm install
npm run doctor      # what works on this machine, and how to fix what does not
npm test            # all local suites, in parallel
npm run demo        # the lifecycle, offline steps
```

Install the Claude Code plugin from the clone:

```bash
claude plugin marketplace add ./salesforce-ai-engineering-lab
claude plugin install sf-ai-toolkit@salesforce-ai-engineering-lab
```

Org setup: [docs/installation](docs/installation/README.md).

## Commands

| Task | Command |
|---|---|
| Static analysis | `npm run scan -- salesforce/force-app` |
| Flow check | `npm run flow-check -- <file.flow-meta.xml>` |
| Impact of a change | `npm run impact -- SRM_Service_Request__c.Priority__c --project salesforce` |
| Deployment preflight | `npm run preflight -- --project salesforce` |
| Discover metadata | `npm run discover -- --help` |
| Check the flagship design | `npm run design:check` |
| Local regression | `npm test` |
| Mutation tests | `npm run mutation` |
| Seeded defects, flagship | `npm run defects` (`-- --org` adds the Apex layer) |
| Org validation and Apex tests | `npm run test:org` |
| MCP server | `npm run mcp` |
| Web app | `npm run web:api` and open http://127.0.0.1:5174 |
| Full demo | `npm run demo -- --org --chat` |
| Privacy and secret scan | `npm run privacy -- --history` |

## Measured results

Every number links to a file in this repository. Results from before the merge keep their original method.

| What | Result | Evidence |
|---|---|---|
| Flagship validation in a dev org | 25/25 components, 14/14 Apex tests | [lifecycle-org.json](results/flagship/lifecycle-org.json) |
| Flagship runtime: MCP, prompt injection, approval, audit, replay | 10/10 checks, scripted approval | [lifecycle-org.json](results/flagship/lifecycle-org.json) |
| Flagship seeded defects | 10/10 caught, 6/10 without an org. Same author for app, tests and defects | [seeded-defects.json](results/flagship/seeded-defects.json) |
| One question through Prompt Builder | median 6.8 s, 97% of it model time (n=5) | [latency.json](results/flagship/latency.json) |
| Headless assistant evals | 48/48 after fixing dataset bugs; first version 13/16 | [headless results](packages/headless-ai/docs/results.md) |
| The original 18 live checks, repeated after the merge | 18/18 | [regression run](results/regression/headless-live-checks-2026-12-23.json) |
| Agentforce agent grounded in Knowledge | **0/6** | [headless results](packages/headless-ai/docs/results.md) |
| Static analysis against 10 planted defects | 3/10 with all Code Analyzer rules, 1/10 with the recommended set | [testing results](packages/testing-framework/docs/actual-results.md) |
| Human-written reference suite | 10/10 defects, 14/16 Apex mutants, 12/16 JavaScript mutants | [testing results](packages/testing-framework/docs/actual-results.md) |
| Designs grounded in metadata | 0 invented components in 206 claims | [advisor results](packages/architecture-advisor/docs/ACTUAL-RESULTS.md) |
| Generic Claude vs skills vs subagents vs toolkit | **Not run.** | [Pending experiments](docs/research/PENDING-EXPERIMENTS.md) |

## Status

| Status | Items |
|---|---|
| Implemented and verified | Plugin, analyzers, org guard, impact, preflight, design validator, planted-defect and mutation harness, custom MCP server, Prompt Builder runtime, approval and audit, web app, flagship app |
| Implemented, not verified | Claude Code and Anthropic API runtimes, the four-condition experiment, browser end-to-end tests, approval by a person in the terminal (only the scripted path has been run) |
| Research or concept | Salesforce Hosted MCP, comparison of integration patterns |
| Planned | See the roadmap |

## Use cases

- Give Claude Code guard rails in an existing SFDX project: install the plugin and add a `.sfai.json`.
- Check an AI-written design before anyone builds it: run the validator against your metadata.
- Find out whether your tests catch anything: plant a defect and run them.
- Add an approval step between an assistant and Salesforce: reuse the proposal store and executor.

## Limitations

- Everything ran on one Windows laptop and one Developer Edition org. Nothing has run in production.
- The local app has one user. The person who approves is whoever is at the keyboard, not a verified identity.
- The analyzers are heuristics without an Apex compiler. The flagship alone exposed four mistakes in them.
- No comparison between Claude setups has been run, so the lab makes no claim that the toolkit improves output.
- `npm install` is shared. The packages use each other through relative paths, so take the whole repository.

## Contributing

1. Run `npm test` and `npm run privacy` before a pull request.
2. A new analyzer rule needs a fixture with a defect and one without.
3. Never edit files under `experiments/results`, `evals/results` or `validation`. They are evidence.
4. Record failures in the [experiment log](docs/research/EXPERIMENT-LOG.md), including your own.
5. Use only personal dev orgs and synthetic data.

## Roadmap

1. Run the four-condition experiment once it has a budget and a signed-in CLI.
2. Connect the Hosted MCP read-only server and compare it with the custom one.
3. Attach an Agentforce Data Library and repeat the six Knowledge questions.
4. Replace the local approver name with a signed-in identity.

## History

This repository merges four earlier ones with their full commit history. See the
[migration record](docs/architecture/MIGRATION-PLAN.md). MIT license.

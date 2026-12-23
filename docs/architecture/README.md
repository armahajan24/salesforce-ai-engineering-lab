# Architecture

## Two kinds of tools

Claude meets Salesforce in two places, and they have different rules.

| | Development time | Run time |
|---|---|---|
| Who asks | A developer in Claude Code | A user in a chat or web app |
| What it touches | Files, and a dev org through the sf CLI | Records, through REST as a restricted user |
| Modules | engineering-toolkit, architecture-advisor, testing-framework | headless-ai, demo-portal |
| Main risk | Wrong org, invented components, weak tests | Reading or changing the wrong record |
| Control | Org guard, validator, planted defects | Sharing and field access, proposals, a person, an audit row |

They share no tools. The plugin has no record access, and the MCP server cannot deploy.

## Dependencies

```mermaid
flowchart TD
  toolkit[engineering-toolkit<br/>no dependencies]
  shared[shared] --> toolkit
  advisor[architecture-advisor] --> shared
  advisor --> toolkit
  testing[testing-framework] --> shared
  testing --> toolkit
  headless[headless-ai<br/>TypeScript, own runtime]
  portal[demo-portal] -- HTTP --> headless
  demo[scripts/demo] --> advisor
  demo --> testing
  demo --> toolkit
  demo --> shared
  demo -- process --> headless
```

`headless-ai` depends on no other package: a runtime service should not need development tools.

## Runtime path of a change

```mermaid
sequenceDiagram
  actor U as User
  participant P as Portal or MCP client
  participant T as Tool layer
  participant S as Salesforce
  U->>P: "Raise SR-00012 to Critical"
  P->>T: propose_service_request_update
  T->>S: Read as the restricted user
  S-->>T: Current values
  T-->>P: Proposal with before and after
  Note over S: Nothing has changed
  U->>P: Reviews and approves
  P->>T: approve, outside the model's tools
  T->>S: Re-read; stop if the values moved
  T->>S: Update and audit row in one transaction
```

## Decisions

**1. One repository, packages in folders, sf plugin in the middle.** The shared `sf` command parser lives inside the
plugin, not in `shared`. Claude Code copies only the plugin folder when it installs it, so the plugin
cannot import from outside. Everything else imports from the plugin. *Trade-off:* a dependency on a plugin looks odd.

**2. The flagship is a separate app.** The testing framework's app is broken on purpose and its results are
published. Building on it would have changed the experiment. *Trade-off:* two Salesforce projects.

**3. Service-request tools are off by default.** `HAL_DOMAINS=service-requests` turns them on. The published
evals measured an assistant with seven tools; adding three would make a re-run incomparable.

**4. `benchmarks/`, `datasets/` and `examples/` are indexes.** The files stay in their packages, where scripts and
result files refer to them by path.

**5. History was kept with `git subtree`.** Every original commit is reachable. The original repositories are unchanged.

**6. The agentic SDLC repository stays out.** Its first human gate has not been passed, and merging would break its audit trail.

**7. No dashboard.** A JSON trace and a table cover what there is to see. A dashboard of a few runs would suggest more data than exists.

The app's own decision, ADR-101, is in the [design](service-requests-design.md).

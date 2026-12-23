# Known limitations

Honest list, kept up to date. If a limitation bites you, open an issue with the snippet.

## Analyzers

- **Not a compiler, no schema.** The analyzers do not know your org's fields or types. They
  did not catch two real compile errors written during this project (filtering on a Long Text
  Area field; using the reserved word `bulk` as an identifier). Only a check-only deploy
  catches those. See the experiment log.
- **Apex call graph is one level deep and same-class only.** `loop → this.helper() → SOQL` is
  found; `loop → OtherClass.helper() → SOQL` is not. PMD's `OperationWithLimitsInLoop` has
  the same blind spot.
- **Heuristics:**
  - `hardcoded-id` requires 15/18 alphanumerics with "00" and at least 4 digits. Unusual Ids
    can slip through, and an Id-shaped business code can be flagged.
  - `without-sharing-unjustified` accepts any comment above the class containing words like
    *justification / reason / because*. It checks that a reason exists, not that it is a good one.
  - `soql-injection` flags concatenation when `String.escapeSingleQuotes` is absent from
    the *file*, not per variable.
  - `lwc-apex-no-error-handling` is file-level: one `catch` anywhere silences it.
- **Inner classes** inherit the outer class's sharing in the analyzer's view. Inner-class
  sharing declarations are not evaluated separately.
- **Flow analyzer** inherits the ported analyzer's limits (see `skills/sf-flow/rules/anti-patterns.md`):
  recursion detection looks for `$Record__Prior` guards only on entry filters / first decision.
- **Impact analysis** searches local source only: no reports, list views, dashboards, email
  templates or managed packages that live only in the org; no dynamic references.

## Hooks

- The org guard parses command text. It cannot see `sf` invoked from a script file, via
  PowerShell tool calls, or through an MCP server. It is a seatbelt, not a sandbox.
- `PostToolUse` cannot prevent a write; it can only send findings back. If the model ignores
  feedback, the file stays as written.
- Hook behaviour inside **plugin subagents**: per the docs, plugin agents ignore their own
  `hooks` frontmatter, but plugin-level `hooks/hooks.json` applies to the session. Not tested
  in subagent-heavy sessions here.

## Compatibility

- Measured with Claude Code **2.1.90**. The official `salesforce-development` plugin requires
  ≥ 2.1.222, so co-installation is untested.
- `claude plugin validate` (2.1.90) only checks manifests; skills/agents/hooks are checked by
  this repo's own structure tests.

## Benchmarks

- Small n (a few runs per cell); one model; three Apex tasks on standard objects. Results
  say nothing about LWC, Flow or Agentforce generation quality.
- Analyzer-based metrics are produced by the toolkit's own analyzer: the toolkit arm is
  partly graded by the tool it was given. The hidden org acceptance tests are the independent
  measure.
- The shared validation org has other projects' automation (e.g. an existing Opportunity
  trigger). Hidden tests are written to be independent of it, but org state can change.

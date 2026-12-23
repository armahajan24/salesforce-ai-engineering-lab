# Reusing the toolkit from other projects

Written for sibling lab projects (e.g. a future `salesforce-agentic-sdlc`) that want the
analyzers or guard without the whole plugin.

## As a plugin dependency

Install the marketplace and plugin (see [INSTALL.md](INSTALL.md)). Skills are namespaced
`sf-ai-toolkit:sf-apex` etc.; agents `sf-ai-toolkit:sf-code-reviewer` etc.

## As a library (Node, zero dependencies)

```js
const path = require('path');
const lib = (m) => require(path.join(TOOLKIT, 'plugins/sf-ai-toolkit/lib', m));

const { analyzeApex } = lib('apex-rules');         // (source, file) -> Finding[]
const { analyzeLwcJs } = lib('lwc-rules');         // (source, file) -> Finding[]
const { analyzePermissions } = lib('metadata-rules');
const { scanPaths, analyzeFile } = lib('scan');    // files/dirs -> [{file, analyzer, findings}]
const { analyzeImpact } = lib('impact');           // (projectRoot, 'Account.Field__c') -> report
const { preflight } = lib('preflight');            // (projectRoot) -> {findings, specifiedTests, command}
const { evaluate } = lib('org-guard');             // (commandString, config) -> {allow, reasons}
const { loadToolkitConfig } = lib('config');       // (startDir) -> {config, file}
```

Finding shape (stable): `{ rule, severity, message, file, line, impact, recommendation, element }`,
severity in `CRITICAL | HIGH | MEDIUM | LOW | INFO`.

## As CLIs

| CLI | exit codes |
|---|---|
| `sfai-scan <paths> [--json] [--fail-on SEV] [--min-severity SEV]` | 0 ok, 1 findings ≥ fail-on, 2 usage/parse error |
| `sfai-impact <target...> [--project dir] [--json]` | 0 |
| `sfai-preflight [--project dir] [--source-dir d] [--json]` | 0 ok, 1 HIGH findings |
| `flow-check <files> [--json] [--fail-on=...]` | see `skills/sf-flow` |

## Benchmark harness

`benchmarks/run.js` + `score.js` are generic: add `benchmarks/tasks/<Tn-name>/{prompt.md, hidden/, reference/, starter/}`
and a `REQUIRED` entry in `score.js`. Always prove a new hidden test with
`node benchmarks/score.js --reference --org <alias>` before running models against it.

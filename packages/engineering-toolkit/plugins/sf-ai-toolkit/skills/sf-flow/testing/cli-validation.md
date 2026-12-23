# Salesforce CLI Integration

Always **detect** rather than assume: check whether the `sf` CLI is on PATH and
whether an org is authenticated before running anything that needs either.

```bash
sf --version                 # confirms the CLI is installed
sf org list                  # confirms which orgs are authenticated, and the default
```

If `sf` isn't found: say so, skip CLI-dependent steps, and fall back to static
analysis only. Don't install the CLI on the user's behalf without asking.

Use the modern `sf` command family (`@salesforce/cli`). Do **not** use the legacy
`sfdx force:*` command namespace — it's deprecated; if you see it used elsewhere in
a repo's scripts, that's worth a note but not something to silently "fix" as a side
effect of a Flow task.

## Deploy validation (no actual deploy)

```bash
sf project deploy validate --source-dir force-app/main/default/flows/<Flow>.flow-meta.xml --target-org <alias>
```

For a multi-package-directory repo (check `sfdx-project.json`'s
`packageDirectories` — flows may live under `core/`, a product package, etc. rather
than the default `force-app`), point `--source-dir` at the actual path the Flow
metadata lives in, not a hardcoded `force-app` guess.

Validate-only (`deploy validate`) checks compilation and dependencies without
committing metadata to the org — always prefer this over a real `deploy start` for
this skill's own verification step. Only run `sf project deploy start` if the user
explicitly asks to actually deploy, and confirm the target org first (deploying to
the wrong org, e.g. a shared UAT/prod alias, is exactly the kind of action worth a
quick confirmation even under otherwise-autonomous operation).

```bash
sf project deploy start --source-dir <path> --target-org <alias>   # only on explicit request
```

## Running tests

```bash
sf apex run test --target-org <alias> --result-format human --synchronous
sf flow test run --flow-name <FlowApiName> --target-org <alias>     # if the flow-test plugin/command is available; verify with `sf flow test run --help` first
```

If `sf flow test run` isn't available in this CLI version, note that Flow Tests
still run as part of `sf project deploy validate`/`deploy start` when
`.flowtest-meta.xml` files are included in the deployed source, and can be run
manually from Setup in the target org.

## Picking a target org

```bash
sf org list
```

Never assume which org is "the" org — if more than one is authenticated and the
user hasn't said which to use, ask, or use the CLI's configured default
(`sf config get target-org`) and say which one you used.

## Scratch org vs. sandbox vs. named org

- **Scratch org**: best for CREATE-mode validation of a brand-new Flow with no
  production data dependency — cheap, disposable.
- **Sandbox / named target org**: needed when the Flow depends on existing
  data/config that isn't captured in scratch-org seed data (custom metadata,
  specific records, managed packages).
- Prefer whichever the repo's own CI/deployment docs already establish as the
  validation target — check for a `docs/` or `dev-tools/`-style convention before
  introducing a new one.

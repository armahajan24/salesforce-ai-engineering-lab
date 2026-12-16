---
name: sf-apex
description: Write, refactor and review Apex classes and triggers to production standards - bulkified (no SOQL/DML/callouts in loops), governor-limit aware, with sharing declared, CRUD/FLS enforced via WITH USER_MODE / AccessLevel.USER_MODE, no hardcoded Ids or secrets, logic-less triggers. Use for any .cls or .trigger work, "review this Apex", "make this bulk-safe", "trigger handler", "selector/service class", governor limit errors.
---

# Apex engineering standards

This skill is the *quality layer*. If the official `salesforce-development` plugin is
installed, its `platform-apex-generate` / `platform-apex-test-generate` skills may scaffold
code; everything written still has to pass the checks below. The plugin's PostToolUse hook
runs the Apex analyzer on every `.cls`/`.trigger` you write and returns MEDIUM+ findings to
you. **Treat hook feedback as a failing build: fix, re-save, and only then continue.**

## Non-negotiables

1. **Bulk by default.** Every entry point takes a collection. No SOQL, DML, callout,
   `Messaging.sendEmail` or `System.enqueueJob` inside a loop, directly or through a
   same-class helper. Pattern: collect Ids → one query → `Map<Id, SObject>` → mutate →
   one DML on a list.
2. **Sharing declared on every top-level class.** `with sharing` by default;
   `inherited sharing` for utilities/selectors called from many contexts;
   `without sharing` only with a comment *above the class* explaining why.
3. **CRUD/FLS in user mode.** Static SOQL: `WITH USER_MODE`. Dynamic SOQL:
   `Database.queryWithBinds(q, binds, AccessLevel.USER_MODE)`. DML: `insert as user rows;`
   or `Database.insert(rows, false, AccessLevel.USER_MODE)`. Where system context is
   intended, say so explicitly with `WITH SYSTEM_MODE` / `as system`. (`WITH SECURITY_ENFORCED`
   is older and throws instead of stripping; prefer USER_MODE on API 56+.)
4. **No injection.** Never concatenate user input into SOQL; use bind variables or
   `queryWithBinds`. `String.escapeSingleQuotes` is the fallback, not the default.
5. **No hardcoded Ids, endpoints or credentials.** Use Custom Metadata, Custom Labels,
   `DeveloperName` lookups and Named Credentials (`callout:Name/path`).
6. **Triggers are one line.** One trigger per object, delegating to a handler class.
7. **Fail loudly and specifically.** Catch only what you can handle; never swallow
   exceptions; use `addError` on records for user-facing validation.

## Layering (keep it small)

`Trigger → Handler (routing) → Service (logic, DML) → Selector (SOQL)`.
Do not introduce a framework the repo does not already use; follow the repo's existing
pattern if there is one (grep `classes/` first).

## Run the analyzer yourself

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-scan.js" force-app/main/default/classes --min-severity MEDIUM
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-scan.js" path/to/MyClass.cls --json
```

Rules and rationale: see the plugin's `docs/ANALYZER-RULES.md` in the repository.
Suppress a finding only with a reason on the line above:
`// sfai-ignore dml-in-loop -- max 5 rows, batch job reworked in TICKET-123`.

The analyzer is a fast first gate, not a compiler. It does not resolve types or follow
calls across classes. Also run Salesforce Code Analyzer (`sf code-analyzer run`, PMD
engine) and a check-only deploy (see the `sf-deployment` skill) before calling code done.

## Governor limits cheat sheet (synchronous / asynchronous)

SOQL 100/200 · rows 50,000 · DML statements 150 · DML rows 10,000 · CPU 10s/60s ·
heap 6MB/12MB · callouts 100 · sendEmail 10 · enqueueJob 50.

## Review output

For reviews, list findings as `SEVERITY file:line [rule] problem → fix`, most severe first,
then the top 3 fixes in order. Do not pad with generic advice that the code does not need.

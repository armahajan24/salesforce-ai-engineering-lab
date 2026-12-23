---
name: sf-metadata-impact
description: Metadata impact analysis before changing or deleting a field, object, Apex class, Flow or LWC - finds every reference in the local SFDX source (Apex, triggers, Flows, LWC, Aura, layouts, FlexiPages, permission sets, validation rules) and rates deploy-break risk. Use for "what uses this field", "can I delete X", "rename impact", "dependency check", PR blast-radius review.
---

# Metadata impact analysis

Deterministic, local, read-only. Run it before any rename/delete/type change.

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-impact.js" Account.Customer_Tier__c
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-impact.js" AccountService OrderFlow_Main --json
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-impact.js" Account.Customer_Tier__c --project path/to/sfdx
```

Targets: `Object.Field__c`, an object API name, an Apex class, a Flow API name, an LWC
name. Output groups references by metadata type with `file:line`, labelled `exact`
(qualified reference) or `probable` (bare field name in a file that mentions the object).

**Risk**: HIGH = referenced by compiled/deployed metadata (Apex, Flow, LWC, layouts,
validation rules): deleting or renaming it fails the deploy or breaks runtime.
MEDIUM = only permission/config references. LOW = no local references.

## Always report the blind spots

The tool prints them; repeat them in your answer:
- Only local source is searched. Reports, list views, dashboards, email templates and
  managed packages that exist only in the org are invisible. If an org is available, also
  check Setup → *Where is this used?* or the Tooling API `MetadataComponentDependency`
  (beta, limited object coverage) using an explicit `--target-org`.
- Dynamic references (`Schema.getGlobalDescribe()`, string-built SOQL) cannot be resolved.
- `probable` matches need human confirmation.

## Change plan template

```
IMPACT  <target>   risk <HIGH|MEDIUM|LOW>
References (<n>): <type>: file:line ...
Plan: 1. update referencing code  2. deploy referencing code  3. destructive change last
Rollback: <how>
Not verified: <org-only references, dynamic references>
```

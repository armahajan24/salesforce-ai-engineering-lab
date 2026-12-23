---
name: sf-lwc
description: Build and review Lightning Web Components - data via wire adapters/Lightning Data Service first, imperative Apex with error handling, no innerHTML/eval, no mutation of @api properties, no hardcoded Ids, SLDS and accessibility, Jest tests. Use for lwc/ folders, "create a component", "review this LWC", component JS/HTML/meta.xml work.
---

# Lightning Web Components

Every `lwc/<name>/<name>.js` you write is scanned by the PostToolUse hook (unsafe HTML,
eval, @api mutation, hardcoded Ids, imperative Apex without error handling). Fix findings
before continuing. ESLint (`eslint-plugin-lwc`, also run by Salesforce Code Analyzer's
eslint engine) covers general lint; this skill focuses on what AI-generated components
most often get wrong.

## Rules

1. **Data access order:** Lightning Data Service (`lightning-record-form`, `getRecord`,
   `getFieldValue`, `updateRecord`) → `@wire` Apex (`cacheable=true`) → imperative Apex.
   Import fields with `@salesforce/schema/Object.Field__c` so dependencies are tracked.
2. **Imperative Apex always has error handling:** `try { await m(); } catch (e) { toast }`.
   Show `e.body?.message` via `ShowToastEvent`; never leave a spinner on failure.
3. **@api properties belong to the parent.** Never reassign them. Copy into a private
   field or use a getter/setter pair; notify the parent with a `CustomEvent`.
4. **No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`.** Use
   template bindings, `lightning-formatted-rich-text`, or `lwc:dom="manual"` only for
   trusted, sanitised third-party library output.
5. **No hardcoded Ids or URLs.** Use `@api recordId`, `NavigationMixin`, Custom Labels.
6. **Accessibility & SLDS:** use base components; label every input; keyboard reachable;
   no colour-only status. Prefer SLDS utility classes / styling hooks over custom CSS.
7. **Meta.xml:** expose only the targets you need; set `isExposed` deliberately.
8. **Apex controllers** follow the `sf-apex` skill: `with sharing`, `WITH USER_MODE`,
   `@AuraEnabled(cacheable=true)` for reads only.

## Tests

Jest via `@salesforce/sfdx-lwc-jest`: mock wire adapters (`registerApexTestWireAdapter`
or `createApexTestWireAdapter`), mock imperative Apex with `jest.mock(..., { virtual: true })`,
assert rendered DOM and dispatched events, and cover the error path.

## Check

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-scan.js" force-app/main/default/lwc
```

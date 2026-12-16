---
name: sf-security
description: Security review of Salesforce code and metadata - sharing declarations, CRUD/FLS (USER_MODE, stripInaccessible), SOQL injection, hardcoded credentials/endpoints/Ids, risky permission sets (ModifyAllData, ViewAllData, Modify All records), LWC XSS, guest/Experience Cloud exposure, secrets and real data in a public repo. Use for "security review", "is this safe", "AppExchange security review prep", permission set review, before merging.
---

# Salesforce security review

Read-only by default: report, do not edit, unless the user asks for fixes.

## 1. Deterministic pass (always first)

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/sfai-scan.js" force-app --min-severity MEDIUM
```

It covers: `missing-sharing-declaration`, `without-sharing-unjustified`,
`soql-missing-user-mode`, `dml-missing-user-mode`, `soql-injection`, `hardcoded-credential`,
`hardcoded-endpoint`, `hardcoded-id`, `lwc-unsafe-html`, `lwc-eval`, `perm-system-critical`,
`perm-object-modify-all`. Report those findings verbatim with file:line.

Then, if available, Salesforce Code Analyzer for PMD security rules and RetireJS:
`sf code-analyzer run --workspace force-app --rule-selector Security --view table`.

## 2. Judgment pass (what tools cannot see)

- **Entry points**: every `@AuraEnabled`, `@RestResource`, `@InvocableMethod`, `global`
  method and Visualforce controller is an attack surface. Who can call it? Does it
  re-check access for the records it receives as parameters (IDOR)?
- **without sharing / system mode**: is the elevated scope as small as possible?
- **Guest and Experience Cloud users**: anything exposed to guest profiles must assume
  hostile input and minimal data exposure.
- **Secrets**: Named/External Credentials only. Grep for `Bearer`, `password`, `sk_`,
  `token` in code, tests, sample data and docs.
- **Data**: test and sample data must be synthetic. No real names, emails, Ids, org URLs.
- **Permissions**: least privilege, assignment via permission sets/groups not profiles;
  justify every system permission.

## 3. Output

```
SECURITY REVIEW  <scope>
Deterministic findings: <n> (CRITICAL a / HIGH b / MEDIUM c)
<SEVERITY> file:line [rule] issue → fix
Judgment findings: ...
Not checked: <what you could not verify, e.g. org-level sharing settings, profiles not in repo>
Verdict: BLOCK | FIX BEFORE MERGE | OK WITH NOTES
```

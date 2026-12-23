# sf-ai-toolkit vs Salesforce Code Analyzer on the seeded fixtures

Code Analyzer versions: `{"code-analyzer":"0.53.0","retire-js":"0.39.0","regex":"0.40.0","eslint":"0.47.0","cpd":"0.46.0","pmd":"0.46.0","flow":"0.41.0"}`, rule selector: Recommended.

Seeded defects: **45**.

**Selection bias, read first:** these fixtures were written while building the toolkit analyzers, so the toolkit detecting all of them is expected by construction and is NOT evidence of better recall on real code. The useful signal is which defect classes Code Analyzer's Recommended rules do not cover, and how noisy each tool is on clean code.

| | count |
|---|---|
| detected by sf-ai-toolkit (by construction) | 45 / 45 |
| detected by Code Analyzer with an equivalent rule on the same line/file | 25 / 45 |

Defect classes with at least one seeded instance that Code Analyzer (Recommended selector only; `--rule-selector all` enables more PMD rules and was not measured) did not flag with an equivalent rule: `invocable-variable-missing-description`, `invocable-missing-description`, `soql-in-loop-indirect`, `dml-in-loop-indirect`, `test-see-all-data`, `test-without-assertions`, `hardcoded-credential`, `hardcoded-endpoint`, `callout-in-loop`, `soql-missing-user-mode`, `without-sharing-unjustified`, `(flow) missing-fault`, `(flow) unused-variable`, `lwc-apex-no-error-handling`, `lwc-console`, `lwc-hardcoded-id`, `lwc-eval`, `perm-object-modify-all`, `perm-object-delete`, `perm-system-critical`

Code Analyzer findings on the *clean* fixtures (files with zero seeded defects):

| clean fixture | Code Analyzer violations | sf-ai-toolkit findings |
|---|---|---|
| apex/GoodAccountService.cls | 4 (pmd:ApexDoc) | 0 |
| apex/GoodServiceTest.cls | 4 (pmd:AnnotationsNamingConventions, pmd:ForLoopsMustUseBraces, pmd:ApexUnitTestClassShouldHaveRunAs) | 0 |
| apex/SafeDynamicQuery.cls | 2 (pmd:ApexDoc) | 0 |
| apex/GoodOpportunityTrigger.trigger | 0 | 0 |
| lwc/lwc/goodPanel/goodPanel.js | 0 | 0 |
| flow/good-flow.flow-meta.xml | 0 | 0 |
| metadata/TK_Reader.permissionset-meta.xml | 0 | 0 |

## Per defect

| fixture | line | seeded defect | sf-ai-toolkit | CA equivalent? | Code Analyzer rule(s) on that line |
|---|---|---|---|---|---|
| apex/AgentActions.cls | 5 | invocable-variable-missing-description | yes | no | - |
| apex/AgentActions.cls | 9 | invocable-missing-description | yes | no | - |
| apex/BadAccountService.cls | 2 | missing-sharing-declaration | yes | yes | pmd:ApexSharingViolations, pmd:ApexDoc |
| apex/BadAccountService.cls | 5 | soql-in-loop | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 5 | soql-missing-user-mode | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 8 | dml-in-loop | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 8 | dml-missing-user-mode | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 15 | hardcoded-id | yes | yes | pmd:AvoidHardcodingId |
| apex/BadAccountService.cls | 16 | soql-in-loop-indirect | yes | no | - |
| apex/BadAccountService.cls | 21 | soql-missing-user-mode | yes | yes | pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 28 | dml-in-loop | yes | yes | pmd:OperationWithLimitsInLoop, pmd:WhileLoopsMustUseBraces, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 28 | dml-missing-user-mode | yes | yes | pmd:OperationWithLimitsInLoop, pmd:WhileLoopsMustUseBraces, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 31 | dml-in-loop | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 31 | dml-missing-user-mode | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadAccountService.cls | 37 | dml-in-loop-indirect | yes | no | - |
| apex/BadOpportunityTrigger.trigger | 1 | trigger-contains-logic | yes | yes | pmd:AvoidLogicInTrigger |
| apex/BadOpportunityTrigger.trigger | 3 | soql-in-loop | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadOpportunityTrigger.trigger | 3 | soql-missing-user-mode | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadOpportunityTrigger.trigger | 5 | dml-in-loop | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadOpportunityTrigger.trigger | 5 | dml-missing-user-mode | yes | yes | pmd:OperationWithLimitsInLoop, pmd:ApexCRUDViolation |
| apex/BadServiceTest.cls | 1 | test-see-all-data | yes | no | pmd:AnnotationsNamingConventions |
| apex/BadServiceTest.cls | 1 | test-without-assertions | yes | no | pmd:AnnotationsNamingConventions |
| apex/BadServiceTest.cls | 5 | hardcoded-id | yes | yes | pmd:AvoidHardcodingId |
| apex/CalloutService.cls | 2 | hardcoded-credential | yes | no | - |
| apex/CalloutService.cls | 8 | hardcoded-endpoint | yes | no | - |
| apex/CalloutService.cls | 9 | hardcoded-credential | yes | yes | pmd:ApexSuggestUsingNamedCred |
| apex/CalloutService.cls | 12 | callout-in-loop | yes | no | pmd:UnusedLocalVariable |
| apex/InjectionController.cls | 5 | soql-injection | yes | yes | pmd:ApexSOQLInjection |
| apex/InjectionController.cls | 5 | soql-missing-user-mode | yes | no | pmd:ApexSOQLInjection |
| apex/InjectionController.cls | 10 | soql-injection | yes | yes | pmd:ApexSOQLInjection |
| apex/SharingVariants.cls | 1 | without-sharing-unjustified | yes | no | pmd:ApexDoc |
| flow/dml-inside-loop.flow-meta.xml | - | (flow) dml-inside-loop | yes | yes | flow:DbInLoop |
| flow/get-inside-loop.flow-meta.xml | - | (flow) get-inside-loop | yes | yes | flow:DbInLoop |
| flow/missing-fault.flow-meta.xml | - | (flow) missing-fault | yes | no | - |
| flow/recursion-risk.flow-meta.xml | - | (flow) recursion-risk | yes | yes | flow:SameRecordUpdate |
| flow/unused-variable.flow-meta.xml | - | (flow) unused-variable | yes | no | - |
| lwc/lwc/badPanel/badPanel.js | 9 | lwc-apex-no-error-handling | yes | no | - |
| lwc/lwc/badPanel/badPanel.js | 10 | lwc-console | yes | no | - |
| lwc/lwc/badPanel/badPanel.js | 11 | lwc-api-mutation | yes | yes | eslint:@lwc/lwc/no-api-reassignments |
| lwc/lwc/badPanel/badPanel.js | 12 | lwc-unsafe-html | yes | yes | eslint:@lwc/lwc/no-inner-html |
| lwc/lwc/badPanel/badPanel.js | 13 | lwc-hardcoded-id | yes | no | eslint:no-unused-vars |
| lwc/lwc/badPanel/badPanel.js | 14 | lwc-eval | yes | no | eslint:no-unused-vars |
| metadata/TK_Risky.permissionset-meta.xml | 4 | perm-object-modify-all | yes | no | - |
| metadata/TK_Risky.permissionset-meta.xml | 4 | perm-object-delete | yes | no | - |
| metadata/TK_Risky.permissionset-meta.xml | 13 | perm-system-critical | yes | no | - |

Notes: a same-line Code Analyzer hit may be a different rule than the seeded defect (e.g. ApexDoc on a declaration line). Read the rule names before concluding. Flow rows compare at file level because Code Analyzer Flow Scanner and this toolkit report elements differently.

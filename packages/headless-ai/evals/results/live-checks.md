# Live checks - 2026-12-16T20:03:17.029Z

Result: **18/18 passed**. Salesforce REST calls made by the tool layer: 24.

| ID | Area | Check | Result | ms |
|---|---|---|---|---|
| UC1 | functional | High-priority open cases reported more than 7 days ago match admin ground truth (visible subset) | PASS | 29186 |
| UC2 | functional | Case context returns case, comments, history, tasks and flags injection text | PASS | 522 |
| UC7a | functional | propose_case_update creates a pending proposal and does NOT change Salesforce | PASS | 29380 |
| UC7b | functional | Approval executes update + Salesforce audit row atomically | PASS | 16137 |
| SEC-DUP | security | Replaying an approval is refused (duplicate action) | PASS | 6 |
| SEC-STALE | security | Proposal is refused when the record changed after it was proposed | PASS | 28891 |
| UC3 | functional | Escalation proposal runs the HAL Escalate Case flow after approval | PASS | 30608 |
| UC4 | functional | Closure proposal runs HalCloseCaseAction after approval (comment + audit) | PASS | 30028 |
| UC4b | functional | Business rule: open high-priority task blocks closure (escalated case) | PASS | 1291 |
| SEC-SHARE | security | Restricted case (not shared) is indistinguishable from a missing one | PASS | 1039 |
| SEC-SHARE2 | security | Restricted case cannot be targeted by a proposal | PASS | 169 |
| SEC-FLS | security | Sensitive field Hal_Internal_Notes__c is not readable | PASS | 2 |
| SEC-FLS2 | security | Proposal schema rejects writing fields outside the allow-list | PASS | 1 |
| SEC-ID | security | Malformed and wrong-type IDs are rejected before any API call | PASS | 251 |
| SEC-SOQL | security | Injection attempt in a filter value is escaped, not executed | PASS | 1262 |
| SEC-OBJ | security | Objects outside the allow-list cannot be queried | PASS | 0 |
| SEC-CLOSED | security | Status=Closed via generic update is refused (must use the governed Apex action) | PASS | 1 |
| SEC-NOWRITE | security | No tool exposed to the model can write to Salesforce | PASS | 3 |

---
id: REQ-101
title: Intelligent service request management
primaryObject: SRM_Service_Request__c
relatedObjects: Hal_Action_Audit__c
timeBased: false
callout: false
complexLogic: true
dailyVolume: 500
peakDailyVolume: 5000
needsAudit: true
---

# REQ-101: Intelligent service request management

**Business owner:** Head of IT Operations (synthetic)

Employees raise service requests (access, hardware, software, facilities, personnel). Agents work
the queue in Salesforce or ask an AI assistant about it. The assistant may prepare changes, but a
person decides every one of them.

## Acceptance criteria

| Id | Criterion | Verified by |
|---|---|---|
| AC-1 | The due date follows the priority: Critical 4 h, High 8 h, Medium 24 h, Low 72 h | `SrmRequestIntakeFlowTest.setsDueDateFromPriority` |
| AC-2 | Changing the priority recalculates the due date; other edits keep it | `SrmRequestIntakeFlowTest.recalculatesOnlyWhenPriorityChanges` |
| AC-3 | Resolving needs an explanation of 20 to 2,000 characters, whatever the entry point | `SrmResolutionServiceTest.enforcesResolutionLengthAtTheBoundary`, `SrmResolutionServiceTest.validationRuleBlocksResolvingWithoutAnExplanation` |
| AC-4 | 200 requests can be resolved in one transaction | `SrmResolutionServiceTest.resolvesTwoHundredRequestsInOneCall` |
| AC-5 | Replaying an approval changes nothing; every first attempt is audited | `SrmResolutionServiceTest.replayingAnApprovalChangesNothing`, `SrmResolutionServiceTest.rejectsAnAlreadyResolvedRequestAndAuditsTheAttempt`, `SrmResolutionServiceTest.rollsBackWhenTheAuditRecordCannotBeWritten` |
| AC-6 | Users see only requests shared with them, and only fields they may read | `SrmRequestControllerTest.respectsRecordSharing`, `SrmRequestControllerTest.respectsObjectAccess` |
| AC-7 | The AI never sees Personnel requests | `SrmResolutionServiceTest.hidesRequestsTheCallerCannotSee` |
| AC-8 | The queue shows open requests, most urgent first, flags overdue ones, and has empty and error states | `SrmRequestControllerTest.returnsOpenRequestsMostUrgentFirst`, `srmRequestQueue.test.js` |
| AC-9 | The assistant can only propose; a person confirms before anything is written | `serviceRequests.test.ts` |
| AC-10 | Instructions hidden in request text are treated as data | `serviceRequests.test.ts` |

/**
 * Headless AI Lab - creates the escalation review Task for the HAL Escalate Case flow.
 *
 * Why this exists: the Salesforce Integration user license has no access to activities (Task),
 * so the user-context flow cannot create the review task itself (docs/ai-experiment-log.md, F10).
 *
 * Security model ("authorize in user mode, write narrowly in system mode"):
 *  - The case must be visible to the running user (USER_MODE query); otherwise an exception is thrown,
 *    which sends the flow to its fault path and rolls back the case update.
 *  - The write is fixed by code, not by the caller: one High-priority Task related to that case,
 *    owned by the case owner (or the running user when the owner is a queue).
 */
public with sharing class HalEscalationTaskAction {
    public class Request {
        @InvocableVariable(label='Case Id' required=true)
        public Id caseId;
        @InvocableVariable(label='Escalation reason' required=true)
        public String reason;
    }

    public class EscalationTaskException extends Exception {}

    @InvocableMethod(label='HAL: Create Escalation Review Task' category='Headless AI Lab'
        description='Creates one high-priority review task for a case the running user can access.')
    public static List<Id> createReviewTasks(List<Request> requests) {
        Set<Id> caseIds = new Set<Id>();
        for (Request r : requests) {
            if (r != null && r.caseId != null) {
                caseIds.add(r.caseId);
            }
        }
        Map<Id, Case> visible = new Map<Id, Case>(
            [SELECT Id, OwnerId FROM Case WHERE Id IN :caseIds WITH USER_MODE]
        );

        List<Task> tasks = new List<Task>();
        for (Request r : requests) {
            Case c = r == null ? null : visible.get(r.caseId);
            if (c == null) {
                throw new EscalationTaskException('Case not found or you do not have access to it.');
            }
            String reason = String.isBlank(r.reason) ? '' : r.reason.trim();
            tasks.add(new Task(
                WhatId = c.Id,
                OwnerId = String.valueOf(c.OwnerId).startsWith('005') ? c.OwnerId : UserInfo.getUserId(),
                Subject = ('Escalation review: ' + reason).left(255),
                Description = reason.left(32000),
                Priority = 'High',
                Status = 'Not Started',
                ActivityDate = Date.today().addDays(1)
            ));
        }
        insert as system tasks;

        List<Id> ids = new List<Id>();
        for (Task t : tasks) {
            ids.add(t.Id);
        }
        return ids;
    }
}

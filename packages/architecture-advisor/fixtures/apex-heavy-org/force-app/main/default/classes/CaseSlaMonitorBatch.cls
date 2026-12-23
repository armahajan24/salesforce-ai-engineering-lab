/**
 * Runs every 15 minutes. Flags open cases that passed their SLA without a first response.
 * It does not notify anyone yet.
 */
public with sharing class CaseSlaMonitorBatch implements Database.Batchable<SObject>, Schedulable {
    /** Starts the batch from the scheduler. */
    public void execute(SchedulableContext sc) {
        Database.executeBatch(new CaseSlaMonitorBatch(), 200);
    }

    /** @return overdue cases */
    public Database.QueryLocator start(Database.BatchableContext bc) {
        return CaseSelector.queryOverdueWithoutResponse();
    }

    /** Flags each overdue case. */
    public void execute(Database.BatchableContext bc, List<Case> scope) {
        for (Case c : scope) {
            c.Escalated__c = true;
            c.Escalation_Reason__c = 'SLA breached without first response';
        }
        TriggerHandler.bypass('CaseTriggerHandler');
        update scope;
        TriggerHandler.clearBypass('CaseTriggerHandler');
    }

    /** Nothing to do. */
    public void finish(Database.BatchableContext bc) {}
}

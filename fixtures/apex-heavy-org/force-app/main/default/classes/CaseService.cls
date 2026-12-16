/**
 * Business rules for Case SLAs. Owns Case DML.
 */
public with sharing class CaseService {
    /**
     * Sets SLA_Due_At__c from SLA_Policy__mdt using the account tier and case priority.
     * @param cases cases in a before-save context
     */
    public static void applySlaDates(List<Case> cases) {
        Set<Id> accountIds = new Set<Id>();
        for (Case c : cases) {
            if (c.AccountId != null && c.SLA_Due_At__c == null) {
                accountIds.add(c.AccountId);
            }
        }
        if (accountIds.isEmpty()) {
            return;
        }
        Map<Id, Account> accounts = AccountSelector.selectByIds(accountIds);
        Datetime nowTs = Datetime.now();
        for (Case c : cases) {
            Account acc = accounts.get(c.AccountId);
            if (acc == null || c.SLA_Due_At__c != null) {
                continue;
            }
            Integer minutes = SlaPolicyService.getResponseMinutes(acc.Tier__c, c.Priority);
            if (minutes != null) {
                c.SLA_Due_At__c = nowTs.addMinutes(minutes);
            }
        }
    }

    /**
     * Stamps First_Response_At__c the first time a case leaves the New status.
     * @param cases new versions
     * @param oldMap old versions
     */
    public static void markFirstResponse(List<Case> cases, Map<Id, Case> oldMap) {
        for (Case c : cases) {
            Case old = oldMap.get(c.Id);
            if (c.First_Response_At__c == null && old.Status == 'New' && c.Status != 'New') {
                c.First_Response_At__c = Datetime.now();
            }
        }
    }

    /**
     * Sends an ops notification when a case is closed. Async via Queueable.
     * @param cases new versions
     * @param oldMap old versions
     */
    public static void notifyStatusChanges(List<Case> cases, Map<Id, Case> oldMap) {
        List<Id> closed = new List<Id>();
        for (Case c : cases) {
            if (c.IsClosed && !oldMap.get(c.Id).IsClosed) {
                closed.add(c.Id);
            }
        }
        if (!closed.isEmpty()) {
            System.enqueueJob(new OutboundNotificationQueueable(closed, 'CASE_CLOSED'));
        }
    }

    /**
     * Clears and recomputes SLA dates for open cases of the given accounts.
     * @param accountIds accounts whose tier changed
     */
    public static void recalculateSlaForAccounts(Set<Id> accountIds) {
        List<Case> openCases = CaseSelector.selectOpenByAccountIds(accountIds);
        for (Case c : openCases) {
            c.SLA_Due_At__c = null;
        }
        applySlaDates(openCases);
        update openCases;
    }
}

/**
 * Routes Account trigger events. Recalculates open Case SLAs when the tier changes.
 */
public with sharing class AccountTriggerHandler extends TriggerHandler {
    protected override String objectName() {
        return 'Account';
    }

    protected override void afterUpdate() {
        Set<Id> changed = new Set<Id>();
        Map<Id, Account> oldMap = (Map<Id, Account>) Trigger.oldMap;
        for (Account acc : (List<Account>) Trigger.new) {
            if (acc.Tier__c != oldMap.get(acc.Id).Tier__c) {
                changed.add(acc.Id);
            }
        }
        if (!changed.isEmpty()) {
            CaseService.recalculateSlaForAccounts(changed);
        }
    }
}

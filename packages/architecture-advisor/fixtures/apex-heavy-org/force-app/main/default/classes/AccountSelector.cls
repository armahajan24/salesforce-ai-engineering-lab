/**
 * All SOQL against Account lives here.
 */
public inherited sharing class AccountSelector {
    /**
     * @param ids account ids
     * @return accounts with tier and success manager
     */
    public static Map<Id, Account> selectByIds(Set<Id> ids) {
        return new Map<Id, Account>([
            SELECT Id, Name, Tier__c, Success_Manager__c, Support_Region__c
            FROM Account
            WHERE Id IN :ids
            WITH USER_MODE
        ]);
    }
}

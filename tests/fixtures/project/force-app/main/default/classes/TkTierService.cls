public with sharing class TkTierService {
    public static List<Account> goldAccounts() {
        return [SELECT Id, TK_Tier__c FROM Account WHERE TK_Tier__c = 'Gold' WITH USER_MODE];
    }
    public static void setTier(Account a, String tier) {
        a.put(Account.TK_Tier__c, tier);
    }
}

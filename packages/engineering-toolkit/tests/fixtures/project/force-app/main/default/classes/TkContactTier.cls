public with sharing class TkContactTier {
    public static List<Contact> rows() {
        return [SELECT Id, TK_Tier__c FROM Contact WITH USER_MODE];
    }
}

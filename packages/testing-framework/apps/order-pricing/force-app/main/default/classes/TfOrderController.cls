/**
 * Read API for the tfOrderTable Lightning web component.
 * See REQUIREMENTS.md, section R3.
 */
public without sharing class TfOrderController {
    @AuraEnabled(cacheable=true)
    public static List<TF_Order__c> getOrders(String tier) {
        String soql = 'SELECT Id, Name, Amount__c, Customer_Tier__c, Discount_Pct__c, Status__c, Internal_Margin__c FROM TF_Order__c';
        Map<String, Object> binds = new Map<String, Object>();
        if (String.isNotBlank(tier)) {
            soql += ' WHERE Customer_Tier__c = \'' + tier + '\'';
        }
        soql += ' ORDER BY Name LIMIT 200';
        List<TF_Order__c> rows = Database.queryWithBinds(soql, binds, AccessLevel.SYSTEM_MODE);
        return rows;
    }
}

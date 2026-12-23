/** Read-only data for the srmRequestQueue component. */
public with sharing class SrmRequestController {
    @TestVisible
    private static final Integer MAX_ROWS = 50;

    /**
     * Open requests, most urgent first.
     * @param priority one priority value, or blank for all
     */
    @AuraEnabled(cacheable=true)
    public static List<SRM_Service_Request__c> getOpenRequests(String priority) {
        String soql = 'SELECT Id, Name, Subject__c, Category__c, Priority__c, Status__c, Due_At__c FROM SRM_Service_Request__c WHERE Status__c != \'Resolved\'';
        Map<String, Object> binds = new Map<String, Object>{ 'maxRows' => MAX_ROWS };
        if (String.isNotBlank(priority)) {
            soql += ' AND Priority__c = :priority';
            binds.put('priority', priority);
        }
        soql += ' ORDER BY Due_At__c ASC NULLS LAST LIMIT :maxRows';
        return Database.queryWithBinds(soql, binds, AccessLevel.USER_MODE);
    }
}

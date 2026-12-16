/**
 * All SOQL against Case lives here.
 */
public inherited sharing class CaseSelector {
    /**
     * @param accountIds account ids
     * @return open cases for those accounts
     */
    public static List<Case> selectOpenByAccountIds(Set<Id> accountIds) {
        return [
            SELECT Id, AccountId, Priority, Status, SLA_Due_At__c
            FROM Case
            WHERE AccountId IN :accountIds AND IsClosed = false
            WITH USER_MODE
        ];
    }

    /**
     * Query locator for open cases whose SLA has passed without a first response.
     * @return locator used by CaseSlaMonitorBatch
     */
    public static Database.QueryLocator queryOverdueWithoutResponse() {
        return Database.getQueryLocator([
            SELECT Id, AccountId, OwnerId, Priority, SLA_Due_At__c, Escalated__c
            FROM Case
            WHERE IsClosed = false
                AND First_Response_At__c = null
                AND Escalated__c = false
                AND SLA_Due_At__c < :Datetime.now()
        ]);
    }
}

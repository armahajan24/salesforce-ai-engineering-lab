/**
 * Writes Integration_Log__c rows. Callers collect logs and flush once.
 */
public without sharing class IntegrationLogger {
    private static List<Integration_Log__c> pending = new List<Integration_Log__c>();

    /**
     * Queues one outbound log row.
     * @param endpoint named credential path
     * @param statusCode HTTP status
     * @param payload request body
     * @param recordId related record
     */
    public static void logOutbound(String endpoint, Integer statusCode, String payload, Id recordId) {
        pending.add(new Integration_Log__c(
            Direction__c = 'Outbound',
            Endpoint__c = endpoint,
            Status_Code__c = statusCode,
            Payload__c = payload,
            Related_Record_Id__c = recordId
        ));
    }

    /** Inserts queued rows. */
    public static void flush() {
        if (!pending.isEmpty()) {
            insert pending;
            pending.clear();
        }
    }
}

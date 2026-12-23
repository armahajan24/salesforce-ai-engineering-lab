/**
 * Sends JSON notifications to the operations webhook through the Ops_Webhook named credential.
 */
public with sharing class OpsNotificationService {
    /**
     * Posts one event per record. Must run in an async context that allows callouts.
     * @param recordIds records to notify about
     * @param eventType event code sent to the webhook
     */
    public static void send(List<Id> recordIds, String eventType) {
        for (Id recordId : recordIds) {
            HttpRequest req = new HttpRequest();
            req.setEndpoint('callout:Ops_Webhook/events');
            req.setMethod('POST');
            req.setHeader('Content-Type', 'application/json');
            String body = JSON.serialize(new Map<String, Object>{ 'type' => eventType, 'recordId' => recordId });
            req.setBody(body);
            HttpResponse res = new Http().send(req);
            IntegrationLogger.logOutbound('callout:Ops_Webhook/events', res.getStatusCode(), body, recordId);
        }
        IntegrationLogger.flush();
    }
}

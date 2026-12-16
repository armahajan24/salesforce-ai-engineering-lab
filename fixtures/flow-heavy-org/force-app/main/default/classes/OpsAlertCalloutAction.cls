/**
 * Invocable action used by the Ops_Alert_Event_Handler flow to post an alert
 * to the Ops_Alerts_API named credential.
 */
public with sharing class OpsAlertCalloutAction {
    /** Flow input. */
    public class Request {
        @InvocableVariable(required=true label='Case Id')
        public String caseId;
        @InvocableVariable(required=true label='Message')
        public String message;
        @InvocableVariable(label='Severity')
        public String severity;
    }

    /**
     * Posts each alert. Called from a platform-event-triggered flow, which runs async.
     * @param requests alerts from the flow
     */
    @InvocableMethod(label='Send Ops Alert' callout=true)
    public static void send(List<Request> requests) {
        for (Request r : requests) {
            HttpRequest req = new HttpRequest();
            req.setEndpoint('callout:Ops_Alerts_API/v1/alerts');
            req.setMethod('POST');
            req.setHeader('Content-Type', 'application/json');
            req.setBody(JSON.serialize(r));
            new Http().send(req);
        }
    }
}

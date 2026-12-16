/**
 * Charges an order through the external payment gateway.
 * See REQUIREMENTS.md, section R4.
 */
public with sharing class TfPaymentGatewayClient {
    public class ChargeResult {
        @AuraEnabled public Boolean success;
        @AuraEnabled public String transactionId;
        @AuraEnabled public String errorMessage;
    }

    public static ChargeResult charge(Id orderId, Decimal amount) {
        ChargeResult result = new ChargeResult();
        if (orderId == null || amount == null || amount <= 0) {
            result.success = false;
            result.errorMessage = 'Invalid charge request';
            return result;
        }

        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:TF_PaymentGateway/v1/charges');
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setTimeout(10000);
        req.setBody(JSON.serialize(new Map<String, Object>{ 'orderId' => orderId, 'amount' => amount }));

        HttpResponse res;
        try {
            res = new Http().send(req);
        } catch (CalloutException e) {
            result.success = false;
            result.errorMessage = 'Gateway unreachable: ' + e.getMessage();
            return result;
        }

        Integer code = res.getStatusCode();
        if (code > 0) {
            try {
                Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
                result.success = true;
                result.transactionId = (String) body.get('id');
            } catch (Exception e) {
                result.success = false;
                result.errorMessage = 'Malformed gateway response';
            }
        } else {
            result.success = false;
            result.errorMessage = 'Gateway error: ' + code;
        }
        return result;
    }
}

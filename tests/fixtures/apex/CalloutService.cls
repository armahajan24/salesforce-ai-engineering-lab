public with sharing class CalloutService {
    private static final String API_KEY = 'sk_live_51HxSyntheticNotReal'; // expect: hardcoded-credential

    public static void push(List<String> payloads) {
        Http http = new Http();
        for (String body : payloads) {
            HttpRequest req = new HttpRequest();
            req.setEndpoint('https://api.example.com/v1/items'); // expect: hardcoded-endpoint
            req.setHeader('Authorization', 'Bearer abc123synthetic'); // expect: hardcoded-credential
            req.setMethod('POST');
            req.setBody(body);
            HttpResponse res = http.send(req); // expect: callout-in-loop
        }
    }

    public static void pushSafely(String body) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Synthetic_Named_Credential/v1/items');
        req.setMethod('POST');
        req.setBody(body);
        new Http().send(req);
    }
}

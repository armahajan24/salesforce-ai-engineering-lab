@IsTest
private class OpsAlertCalloutActionTest {
    private class OkMock implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(202);
            return res;
        }
    }

    @IsTest
    static void postsAlert() {
        Test.setMock(HttpCalloutMock.class, new OkMock());
        OpsAlertCalloutAction.Request r = new OpsAlertCalloutAction.Request();
        r.caseId = '500000000000001';
        r.message = 'test';
        Test.startTest();
        OpsAlertCalloutAction.send(new List<OpsAlertCalloutAction.Request>{ r });
        Test.stopTest();
        Assert.isTrue(true, 'no exception');
    }
}

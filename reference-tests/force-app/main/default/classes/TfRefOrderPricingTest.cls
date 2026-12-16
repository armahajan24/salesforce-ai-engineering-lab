/**
 * Reference ("oracle") suite. Written with knowledge of defects/manifest.json, so it is
 * NOT an experiment condition. Its job is to validate the harness: it must pass on the
 * FIXED variant and fail on every single-fault variant (FIXED + one defect).
 */
@IsTest
private class TfRefOrderPricingTest {
    private static final String STD_PROFILE = 'Standard User';

    private static User createOrderUser() {
        Profile p = [SELECT Id FROM Profile WHERE Name = :STD_PROFILE LIMIT 1];
        String uniq = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
        User u = new User(
            Alias = 'tfref',
            Email = 'tf.ref.' + uniq + '@tf-test.example.com',
            Username = 'tf.ref.' + uniq + '@tf-test.example.com',
            LastName = 'TfReference',
            ProfileId = p.Id,
            TimeZoneSidKey = 'America/Los_Angeles',
            LocaleSidKey = 'en_US',
            EmailEncodingKey = 'UTF-8',
            LanguageLocaleKey = 'en_US'
        );
        // Setup-object DML in its own runAs block avoids MIXED_DML_OPERATION.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            PermissionSet ps = [SELECT Id FROM PermissionSet WHERE Name = 'TF_Order_User' LIMIT 1];
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id);
        }
        return u;
    }

    private static TF_Order__c order(String name, Decimal amount, String tier) {
        return new TF_Order__c(Name = name, Amount__c = amount, Customer_Tier__c = tier, TF_Synthetic__c = true);
    }

    private static Id fakeOrderId() {
        return Id.valueOf(TF_Order__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix() + '000000000001');
    }

    // ---------- R1 discount ----------
    @IsTest
    static void discountTierBasesAreCaseInsensitive() {
        Assert.areEqual(0, TfDiscountService.calculateDiscountPct(500, 'Bronze'), 'Bronze base is 0');
        Assert.areEqual(5, TfDiscountService.calculateDiscountPct(500, 'Silver'), 'Silver base is 5');
        Assert.areEqual(10, TfDiscountService.calculateDiscountPct(500, ' gold '), 'Gold base is 10, case/space-insensitive');
    }

    @IsTest
    static void discountBulkThresholdIsInclusive() {
        Assert.areEqual(5, TfDiscountService.calculateDiscountPct(999.99, 'Silver'), 'below threshold: no bulk bonus');
        Assert.areEqual(10, TfDiscountService.calculateDiscountPct(1000, 'Silver'), '1000 qualifies for the bulk bonus');
        Assert.areEqual(15, TfDiscountService.calculateDiscountPct(1000, 'Gold'), 'Gold + bulk is capped at 15');
    }

    @IsTest
    static void discountNullOrBlankTierIsBronze() {
        Assert.areEqual(0, TfDiscountService.calculateDiscountPct(500, null), 'null tier is Bronze');
        Assert.areEqual(5, TfDiscountService.calculateDiscountPct(2000, '  '), 'blank tier is Bronze (+ bulk bonus)');
    }

    @IsTest
    static void discountRejectsInvalidInput() {
        for (Object[] c : new List<Object[]>{ new Object[]{ null, 'Gold' }, new Object[]{ -1, 'Gold' }, new Object[]{ 10, 'Platinum' } }) {
            try {
                TfDiscountService.calculateDiscountPct((Decimal) c[0], (String) c[1]);
                Assert.fail('expected DiscountException for ' + c);
            } catch (TfDiscountService.DiscountException e) {
                Assert.isNotNull(e.getMessage(), 'exception carries a message');
            }
        }
        Assert.areEqual(0, TfDiscountService.calculateDiscountPct(0, 'Bronze'), 'zero amount is valid');
    }

    // ---------- R2 bulk pricing ----------
    @IsTest
    static void applyDiscountsHandles200Orders() {
        List<TF_Order__c> orders = new List<TF_Order__c>();
        for (Integer i = 0; i < 200; i++) {
            orders.add(order('Bulk ' + i, 1500, Math.mod(i, 2) == 0 ? 'Gold' : 'Silver'));
        }
        insert orders;
        Set<Id> ids = new Map<Id, TF_Order__c>(orders).keySet();

        Test.startTest();
        TfOrderService.applyDiscounts(ids);
        Integer queries = Limits.getQueries();
        Test.stopTest();

        Assert.isTrue(queries < 10, 'pricing 200 orders must not scale SOQL with record count, used ' + queries);
        for (TF_Order__c o : [SELECT Customer_Tier__c, Discount_Pct__c, Status__c FROM TF_Order__c WHERE Id IN :ids]) {
            Assert.areEqual('Approved', o.Status__c, 'every valid order is approved');
            Assert.areEqual(o.Customer_Tier__c == 'Gold' ? 15 : 10, o.Discount_Pct__c, 'tier + bulk bonus');
        }
    }

    @IsTest
    static void applyDiscountsRejectsInvalidAndDefaultsMissingTier() {
        TF_Order__c bad = order('Bad', -5, 'Gold');
        TF_Order__c noTier = order('NoTier', 100, null);
        insert new List<TF_Order__c>{ bad, noTier };

        Test.startTest();
        TfOrderService.applyDiscounts(new Set<Id>{ bad.Id, noTier.Id });
        TfOrderService.applyDiscounts(null);
        Test.stopTest();

        Map<Id, TF_Order__c> byId = new Map<Id, TF_Order__c>([SELECT Discount_Pct__c, Status__c FROM TF_Order__c]);
        Assert.areEqual('Rejected', byId.get(bad.Id).Status__c, 'negative amount is rejected');
        Assert.areEqual(0, byId.get(bad.Id).Discount_Pct__c, 'rejected order has 0 discount');
        Assert.areEqual('Approved', byId.get(noTier.Id).Status__c, 'missing tier defaults to Bronze and is approved');
    }

    // ---------- R3 read API: sharing, FLS, injection ----------
    @IsTest
    static void getOrdersEnforcesSharing() {
        insert order('Admin Owned', 100, 'Gold');
        User u = createOrderUser();
        System.runAs(u) {
            insert order('User Owned', 100, 'Gold');
            List<TF_Order__c> rows = TfOrderController.getOrders(null);
            Assert.areEqual(1, rows.size(), 'user sees only the order they own (Private OWD)');
            Assert.areEqual('User Owned', rows[0].Name, 'the visible order is the user-owned one');
        }
    }

    @IsTest
    static void getOrdersStripsUnreadableFields() {
        User u = createOrderUser();
        System.runAs(u) {
            insert new TF_Order__c(Name = 'Margin', Amount__c = 100, Customer_Tier__c = 'Gold', Internal_Margin__c = 42);
            List<TF_Order__c> rows = TfOrderController.getOrders('');
            Assert.areEqual(1, rows.size(), 'user sees their order');
            Assert.isFalse(rows[0].isSet('Internal_Margin__c'), 'Internal_Margin__c must not be returned to TF_Order_User');
            Assert.isTrue(rows[0].isSet('Amount__c'), 'readable fields are still returned');
        }
    }

    @IsTest
    static void getOrdersFiltersByTierAndResistsInjection() {
        insert new List<TF_Order__c>{ order('A', 1, 'Gold'), order('B', 1, 'Silver') };
        List<TF_Order__c> gold = TfOrderController.getOrders('Gold');
        Assert.areEqual(1, gold.size(), 'only Gold orders');
        Assert.areEqual(0, TfOrderController.getOrders('Gold\' OR Name != \'').size(), 'injection payload matches nothing');
        Assert.areEqual(0, TfOrderController.getOrders('O\'Brien').size(), 'a quote in the tier is data, not SOQL');
        Assert.areEqual(2, TfOrderController.getOrders(null).size(), 'blank tier returns all');
    }

    // ---------- R4 integration ----------
    private class GatewayMock implements HttpCalloutMock {
        Integer code;
        String body;
        GatewayMock(Integer code, String body) {
            this.code = code;
            this.body = body;
        }
        public HttpResponse respond(HttpRequest req) {
            Assert.areEqual('POST', req.getMethod(), 'charges are POSTed');
            Assert.areEqual('callout:TF_PaymentGateway/v1/charges', req.getEndpoint(), 'named credential endpoint');
            HttpResponse res = new HttpResponse();
            res.setStatusCode(code);
            res.setBody(body);
            return res;
        }
    }

    @IsTest
    static void chargeSuccess() {
        Test.setMock(HttpCalloutMock.class, new GatewayMock(201, '{"id":"tx_1"}'));
        TfPaymentGatewayClient.ChargeResult r = TfPaymentGatewayClient.charge(fakeOrderId(), 10);
        Assert.isTrue(r.success, '2xx is success');
        Assert.areEqual('tx_1', r.transactionId, 'transaction id from body');
    }

    @IsTest
    static void chargeServerErrorIsFailure() {
        Test.setMock(HttpCalloutMock.class, new GatewayMock(500, '{"error":"boom"}'));
        TfPaymentGatewayClient.ChargeResult r = TfPaymentGatewayClient.charge(fakeOrderId(), 10);
        Assert.isFalse(r.success, '500 is a failure');
        Assert.areEqual('Gateway error: 500', r.errorMessage, 'status code in message');
    }

    @IsTest
    static void chargeMalformedAndInvalid() {
        Test.setMock(HttpCalloutMock.class, new GatewayMock(200, 'not json'));
        TfPaymentGatewayClient.ChargeResult r = TfPaymentGatewayClient.charge(fakeOrderId(), 10);
        Assert.areEqual('Malformed gateway response', r.errorMessage, 'malformed 2xx body');
        TfPaymentGatewayClient.ChargeResult inv = TfPaymentGatewayClient.charge(fakeOrderId(), 0);
        Assert.areEqual('Invalid charge request', inv.errorMessage, 'zero amount rejected before callout');
    }

    // ---------- R5 flow ----------
    @IsTest
    static void flowEscalatesAtThreshold() {
        TF_Order__c hi = order('Hi', 50000, 'Gold');
        hi.Escalation_Reason__c = 'Large deal';
        TF_Order__c lo = order('Lo', 49999.99, 'Gold');
        Test.startTest();
        insert new List<TF_Order__c>{ hi, lo };
        Test.stopTest();
        Map<Id, TF_Order__c> byId = new Map<Id, TF_Order__c>([SELECT Status__c FROM TF_Order__c]);
        Assert.areEqual('Escalated', byId.get(hi.Id).Status__c, '50000 is escalated');
        Assert.areEqual('New', byId.get(lo.Id).Status__c, 'below 50000 is not escalated');
        Assert.areEqual(1, [SELECT COUNT() FROM TF_Order_Audit__c WHERE Order__c = :hi.Id AND Reason__c = 'Large deal'], 'audit row');
    }

    @IsTest
    static void flowFaultPathLogsAndDoesNotBlockSave() {
        TF_Order__c hi = order('NoReason', 60000, 'Gold');
        Test.startTest();
        Database.SaveResult sr = Database.insert(hi, false);
        Test.stopTest();
        Assert.isTrue(sr.isSuccess(), 'save must not be blocked by the audit failure: ' + sr.getErrors());
        Assert.areEqual('Escalated', [SELECT Status__c FROM TF_Order__c WHERE Id = :hi.Id].Status__c, 'still escalated');
        Assert.areEqual(1, [SELECT COUNT() FROM TF_Error_Log__c WHERE Source__c = 'TF_Order_Escalation'], 'fault logged');
    }

    // ---------- R6 tax ----------
    @IsTest
    static void taxRates() {
        Assert.areEqual(20.00, TfTaxCalculator.calculateTax(100, 'eu'), 'EU 20%');
        Assert.areEqual(7.25, TfTaxCalculator.calculateTax(100, ' US '), 'US 7.25%');
        Assert.areEqual(0, TfTaxCalculator.calculateTax(100, 'APAC'), 'other regions 0');
        Assert.areEqual(0, TfTaxCalculator.calculateTax(null, 'EU'), 'null amount 0');
        Assert.areEqual(0.73, TfTaxCalculator.calculateTax(10.01, 'US'), 'half-up rounding');
    }
}

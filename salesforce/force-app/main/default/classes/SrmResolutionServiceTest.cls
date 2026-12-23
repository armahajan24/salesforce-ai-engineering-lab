@IsTest
private class SrmResolutionServiceTest {
    private static final String GOOD = 'Reset the VPN token and confirmed the login works.';

    private static List<SRM_Service_Request__c> createRequests(Integer count) {
        List<SRM_Service_Request__c> rows = new List<SRM_Service_Request__c>();
        for (Integer i = 0; i < count; i++) {
            rows.add(new SRM_Service_Request__c(Subject__c = 'Request ' + i, Category__c = 'Access'));
        }
        insert as system rows;
        return rows;
    }

    private static SrmResolveRequestAction.Request build(Id requestId, String resolution, String key) {
        SrmResolveRequestAction.Request req = new SrmResolveRequestAction.Request();
        req.requestId = requestId;
        req.resolution = resolution;
        req.idempotencyKey = key;
        req.channel = 'apex-test';
        return req;
    }

    private static SrmResolveRequestAction.Result resolveOne(Id requestId, String resolution, String key) {
        return SrmResolveRequestAction.resolve(new List<SrmResolveRequestAction.Request>{ build(requestId, resolution, key) })[0];
    }

    @IsTest
    static void resolvesTwoHundredRequestsInOneCall() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            List<SRM_Service_Request__c> rows = createRequests(200);
            List<SrmResolveRequestAction.Request> requests = new List<SrmResolveRequestAction.Request>();
            for (SRM_Service_Request__c row : rows) {
                requests.add(build(row.Id, GOOD, 'bulk-' + row.Id));
            }
            Test.startTest();
            List<SrmResolveRequestAction.Result> results = SrmResolveRequestAction.resolve(requests);
            Assert.isTrue(Limits.getQueries() <= 5, 'Queries must not grow with the batch: ' + Limits.getQueries());
            Test.stopTest();
            for (SrmResolveRequestAction.Result res : results) {
                Assert.areEqual('RESOLVED', res.code, res.message);
                Assert.isNotNull(res.auditId, 'Every resolution is audited');
            }
            Assert.areEqual(200, [SELECT COUNT() FROM SRM_Service_Request__c WHERE Id IN :rows AND Status__c = 'Resolved' AND Resolved_At__c != NULL WITH SYSTEM_MODE]);
        }
    }

    @IsTest
    static void enforcesResolutionLengthAtTheBoundary() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            List<SRM_Service_Request__c> rows = createRequests(2);
            Assert.areEqual('VALIDATION_ERROR', resolveOne(rows[0].Id, 'x'.repeat(19), 'k19').code);
            Assert.areEqual('RESOLVED', resolveOne(rows[1].Id, 'x'.repeat(20), 'k20').code);
            Assert.areEqual('VALIDATION_ERROR', resolveOne(rows[0].Id, null, 'knull').code);
            Assert.areEqual('VALIDATION_ERROR', resolveOne(rows[0].Id, 'x'.repeat(2001), 'k2001').code);
            Assert.areEqual('VALIDATION_ERROR', resolveOne(rows[0].Id, GOOD, ' ').code);
        }
    }

    @IsTest
    static void replayingAnApprovalChangesNothing() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            List<SRM_Service_Request__c> rows = createRequests(2);
            Assert.areEqual('RESOLVED', resolveOne(rows[0].Id, GOOD, 'same-key').code);
            SrmResolveRequestAction.Result replay = resolveOne(rows[1].Id, GOOD, 'same-key');
            Assert.areEqual('DUPLICATE_REQUEST', replay.code);
            Assert.areEqual('New', [SELECT Status__c FROM SRM_Service_Request__c WHERE Id = :rows[1].Id WITH SYSTEM_MODE].Status__c);
            Assert.areEqual(1, [SELECT COUNT() FROM Hal_Action_Audit__c WHERE Idempotency_Key__c = 'same-key' WITH SYSTEM_MODE]);
        }
    }

    @IsTest
    static void rollsBackWhenTheAuditRecordCannotBeWritten() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            SRM_Service_Request__c row = createRequests(1)[0];
            SrmResolutionService.auditAction = 'x'.repeat(81); // longer than the field
            SrmResolveRequestAction.Result result = resolveOne(row.Id, GOOD, 'no-audit');
            Assert.areEqual('AUDIT_FAILED', result.code);
            Assert.isFalse(result.success);
            Assert.areEqual('New', [SELECT Status__c FROM SRM_Service_Request__c WHERE Id = :row.Id WITH SYSTEM_MODE].Status__c);
        }
    }

    @IsTest
    static void recordsTheReportedApproverAndProposal() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            SrmResolveRequestAction.Request req = build(createRequests(1)[0].Id, GOOD, 'with-approver');
            req.approvedBy = 'Test Approver';
            req.proposalId = 'proposal-1';
            Assert.areEqual('RESOLVED', SrmResolveRequestAction.resolve(new List<SrmResolveRequestAction.Request>{ req })[0].code);
            Hal_Action_Audit__c audit = [SELECT Approved_By__c, Proposal_Id__c FROM Hal_Action_Audit__c WHERE Idempotency_Key__c = 'with-approver' WITH SYSTEM_MODE];
            Assert.areEqual('Test Approver', audit.Approved_By__c);
            Assert.areEqual('proposal-1', audit.Proposal_Id__c);
        }
    }

    @IsTest
    static void rejectsAnAlreadyResolvedRequestAndAuditsTheAttempt() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            Id requestId = createRequests(1)[0].Id;
            resolveOne(requestId, GOOD, 'first');
            SrmResolveRequestAction.Result second = resolveOne(requestId, GOOD, 'second');
            Assert.areEqual('ALREADY_RESOLVED', second.code);
            Assert.areEqual('Rejected', [SELECT Outcome__c FROM Hal_Action_Audit__c WHERE Idempotency_Key__c = 'second' WITH SYSTEM_MODE].Outcome__c);
        }
    }

    @IsTest
    static void hidesRequestsTheCallerCannotSee() {
        SRM_Service_Request__c personnel = new SRM_Service_Request__c(Subject__c = 'Private matter', Category__c = 'Personnel');
        insert as system personnel;
        System.runAs(SrmTestUsers.create('SRM_Integration')) {
            SrmResolveRequestAction.Result res = resolveOne(personnel.Id, GOOD, 'hidden');
            Assert.areEqual('NOT_FOUND_OR_NO_ACCESS', res.code);
        }
        Assert.areEqual('New', [SELECT Status__c FROM SRM_Service_Request__c WHERE Id = :personnel.Id WITH SYSTEM_MODE].Status__c);
    }

    @IsTest
    static void validationRuleBlocksResolvingWithoutAnExplanation() {
        SRM_Service_Request__c row = createRequests(1)[0];
        row.Status__c = 'Resolved';
        Database.SaveResult save = Database.update(row, false, AccessLevel.SYSTEM_MODE);
        Assert.isFalse(save.isSuccess());
        Assert.areEqual(StatusCode.FIELD_CUSTOM_VALIDATION_EXCEPTION, save.getErrors()[0].getStatusCode());
    }
}

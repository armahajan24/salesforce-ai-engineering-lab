/**
 * Tests run the business action as a least-privilege "integration-like" user
 * (Minimum Access profile + Hal_Integration_Access + member of the HAL AI Integration
 * group), because that is who calls it in production. Test data setup and assertion
 * queries use SYSTEM_MODE explicitly: since API v67.0 Apex defaults to user mode, and
 * the deploying admin has no field-level access to the new HAL fields.
 *
 * Record access: in the org, the criteria-based sharing rule Hal_Share_Standard_Cases_With_AI
 * grants the HAL AI Integration group access to Standard cases. Group membership created inside
 * an Apex test did not yield access through that rule (see docs/ai-experiment-log.md, F6), so the
 * tests grant the same Edit access with explicit manual shares and the sharing RULE itself is
 * verified end-to-end by the live security suite (evals/security).
 */
@IsTest
private class HalCaseResolutionServiceTest {
    private static final String RESOLUTION = 'Customer confirmed the replacement unit works as expected.';

    @TestSetup
    static void setup() {
        HalTestUsers.createIntegrationLikeUser();
        Account acc = new Account(Name = 'HAL Test Account');
        Database.insert(acc, AccessLevel.SYSTEM_MODE);
        List<Case> cases = new List<Case>();
        for (Integer i = 0; i < 3; i++) {
            cases.add(new Case(AccountId = acc.Id, Subject = 'HAL test ' + i, Status = 'New', Priority = 'Medium', Hal_Visibility__c = 'Standard'));
        }
        cases.add(new Case(AccountId = acc.Id, Subject = 'HAL closed', Status = 'Closed', Priority = 'Low', Hal_Visibility__c = 'Standard'));
        cases.add(new Case(AccountId = acc.Id, Subject = 'HAL restricted', Status = 'New', Priority = 'High', Hal_Visibility__c = 'Restricted', Hal_Internal_Notes__c = 'Synthetic sensitive note'));
        Database.insert(cases, AccessLevel.SYSTEM_MODE);
        shareWithIntegrationUser(cases);
    }

    /** Mirrors the sharing rule: only Standard cases are shared with the integration user. */
    private static void shareWithIntegrationUser(List<Case> cases) {
        Id userId = integrationUser().Id;
        List<CaseShare> shares = new List<CaseShare>();
        for (Case c : cases) {
            if (c.Hal_Visibility__c == 'Standard') {
                shares.add(new CaseShare(CaseId = c.Id, UserOrGroupId = userId, CaseAccessLevel = 'Edit', RowCause = 'Manual'));
            }
        }
        Database.insert(shares, AccessLevel.SYSTEM_MODE);
    }

    private static User integrationUser() {
        return [SELECT Id FROM User WHERE LastName = 'HAL Integration Test' AND IsActive = TRUE ORDER BY CreatedDate DESC LIMIT 1];
    }

    private static HalCloseCaseAction.Request req(Id caseId, String resolution, String key) {
        HalCloseCaseAction.Request r = new HalCloseCaseAction.Request();
        r.caseId = caseId;
        r.resolution = resolution;
        r.idempotencyKey = key;
        r.channel = 'apex-test';
        return r;
    }

    private static List<HalCloseCaseAction.Result> runAsIntegration(List<HalCloseCaseAction.Request> reqs) {
        List<HalCloseCaseAction.Result> res;
        System.runAs(integrationUser()) {
            res = HalCloseCaseAction.closeCases(reqs);
        }
        return res;
    }

    private static List<Case> openCases() {
        return [SELECT Id FROM Case WHERE Subject LIKE 'HAL test%' WITH SYSTEM_MODE ORDER BY Subject];
    }

    private static String statusOf(Id caseId) {
        return [SELECT Status FROM Case WHERE Id = :caseId WITH SYSTEM_MODE].Status;
    }

    @IsTest
    static void closesCaseAddsPrivateCommentAndAudit() {
        Case c = openCases()[0];
        Test.startTest();
        List<HalCloseCaseAction.Result> res = runAsIntegration(new List<HalCloseCaseAction.Request>{ req(c.Id, RESOLUTION, 'k-1') });
        Test.stopTest();

        Assert.isTrue(res[0].success, 'Expected success but got ' + res[0].code + ': ' + res[0].message);
        Assert.areEqual('CLOSED', res[0].code);
        Assert.areEqual('Closed', statusOf(c.Id), 'Case should be closed');
        CaseComment cc = [SELECT CommentBody, IsPublished FROM CaseComment WHERE ParentId = :c.Id WITH SYSTEM_MODE];
        Assert.areEqual(RESOLUTION, cc.CommentBody, 'Resolution must be stored as the comment');
        Assert.isFalse(cc.IsPublished, 'Resolution comment must stay internal');
        Hal_Action_Audit__c audit = [
            SELECT Outcome__c, Channel__c, Target_Record_Id__c, Action__c
            FROM Hal_Action_Audit__c
            WHERE Id = :res[0].auditId
            WITH SYSTEM_MODE
        ];
        Assert.areEqual('Succeeded', audit.Outcome__c);
        Assert.areEqual('apex-test', audit.Channel__c);
        Assert.areEqual('CLOSE_CASE', audit.Action__c);
        Assert.areEqual(String.valueOf(c.Id), audit.Target_Record_Id__c);
    }

    @IsTest
    static void replayedIdempotencyKeyIsRejectedWithoutSecondWrite() {
        List<Case> cases = openCases();
        runAsIntegration(new List<HalCloseCaseAction.Request>{ req(cases[0].Id, RESOLUTION, 'dup-key') });
        Test.startTest();
        // Same key replayed, even against a different case, must not write anything.
        List<HalCloseCaseAction.Result> res = runAsIntegration(new List<HalCloseCaseAction.Request>{ req(cases[1].Id, RESOLUTION, 'dup-key') });
        Test.stopTest();
        Assert.areEqual('DUPLICATE_REQUEST', res[0].code);
        Assert.areNotEqual('Closed', statusOf(cases[1].Id), 'Second case must stay open');
        Assert.areEqual(1, [SELECT COUNT() FROM Hal_Action_Audit__c WHERE Idempotency_Key__c = 'dup-key' WITH SYSTEM_MODE], 'Exactly one audit row per key');
    }

    @IsTest
    static void duplicateKeysInsideOneBatchOnlyApplyOnce() {
        List<Case> cases = openCases();
        List<HalCloseCaseAction.Result> res = runAsIntegration(
            new List<HalCloseCaseAction.Request>{ req(cases[0].Id, RESOLUTION, 'same'), req(cases[1].Id, RESOLUTION, 'same') }
        );
        Assert.areEqual('CLOSED', res[0].code);
        Assert.areEqual('DUPLICATE_REQUEST', res[1].code);
        Assert.areNotEqual('Closed', statusOf(cases[1].Id));
    }

    @IsTest
    static void validationErrors() {
        Case c = openCases()[0];
        Account a = [SELECT Id FROM Account WITH SYSTEM_MODE LIMIT 1];
        List<HalCloseCaseAction.Result> res = runAsIntegration(
            new List<HalCloseCaseAction.Request>{
                req(c.Id, 'too short', 'v-1'),
                req(a.Id, RESOLUTION, 'v-2'), // wrong object type
                req(c.Id, RESOLUTION, ''), // missing key
                req(c.Id, 'x'.repeat(2001), 'v-4'),
                null
            }
        );
        for (HalCloseCaseAction.Result r : res) {
            Assert.areEqual('VALIDATION_ERROR', r.code, 'Unexpected: ' + r.message);
            Assert.isFalse(r.success);
        }
        Assert.areEqual('New', statusOf(c.Id), 'Invalid requests must not modify data');
        Assert.areEqual(
            3,
            [SELECT COUNT() FROM Hal_Action_Audit__c WHERE Outcome__c = 'Rejected' WITH SYSTEM_MODE],
            'Rejected requests with a usable key are audited'
        );
    }

    @IsTest
    static void alreadyClosedAndOpenTasksAreBlocked() {
        Case closedCase = [SELECT Id FROM Case WHERE Subject = 'HAL closed' WITH SYSTEM_MODE];
        Case withTask = openCases()[0];
        Database.insert(new Task(WhatId = withTask.Id, Subject = 'Call back', Priority = 'High', Status = 'Not Started'), AccessLevel.SYSTEM_MODE);
        List<HalCloseCaseAction.Result> res = runAsIntegration(
            new List<HalCloseCaseAction.Request>{ req(closedCase.Id, RESOLUTION, 'c-1'), req(withTask.Id, RESOLUTION, 'c-2') }
        );
        Assert.areEqual('ALREADY_CLOSED', res[0].code);
        Assert.areEqual('OPEN_TASKS', res[1].code, res[1].message);
        Assert.areNotEqual('Closed', statusOf(withTask.Id));
    }

    @IsTest
    static void nonexistentCaseLooksIdenticalToInaccessibleCase() {
        Case ghostCase = openCases()[0];
        Id ghost = ghostCase.Id;
        Database.delete(ghostCase, AccessLevel.SYSTEM_MODE);
        Case restricted = [SELECT Id FROM Case WHERE Subject = 'HAL restricted' WITH SYSTEM_MODE];
        List<HalCloseCaseAction.Result> res = runAsIntegration(
            new List<HalCloseCaseAction.Request>{ req(ghost, RESOLUTION, 'g-1'), req(restricted.Id, RESOLUTION, 'g-2') }
        );
        Assert.areEqual('NOT_FOUND_OR_NO_ACCESS', res[0].code);
        Assert.areEqual(res[0].code, res[1].code, 'Missing and inaccessible records must be indistinguishable');
        Assert.areEqual(res[0].message, res[1].message, 'Messages must not leak existence');
    }

    @IsTest
    static void sharingIsEnforcedForRestrictedCases() {
        Case restricted = [SELECT Id FROM Case WHERE Subject = 'HAL restricted' WITH SYSTEM_MODE];
        List<HalCloseCaseAction.Result> res = runAsIntegration(new List<HalCloseCaseAction.Request>{ req(restricted.Id, RESOLUTION, 'r-1') });
        Assert.areEqual('NOT_FOUND_OR_NO_ACCESS', res[0].code, 'Sharing must be enforced: ' + res[0].message);
        Assert.areEqual('New', statusOf(restricted.Id));
        System.runAs(integrationUser()) {
            Assert.areEqual(0, [SELECT COUNT() FROM Case WHERE Id = :restricted.Id], 'Integration user must not see restricted cases');
            Assert.areEqual(3, [SELECT COUNT() FROM Case WHERE Subject LIKE 'HAL test%'], 'Integration user sees the shared standard cases');
        }
    }

    @IsTest
    static void integrationUserHasNoAccessToSensitiveField() {
        System.runAs(integrationUser()) {
            Assert.isFalse(Schema.SObjectType.Case.fields.Hal_Internal_Notes__c.isAccessible(), 'FLS must hide the sensitive field');
            Boolean blocked = false;
            try {
                List<Case> leaked = [SELECT Id, Hal_Internal_Notes__c FROM Case WITH USER_MODE LIMIT 1];
                Assert.fail('USER_MODE query on the sensitive field returned ' + leaked.size() + ' row(s)');
            } catch (QueryException e) {
                blocked = true;
            }
            Assert.isTrue(blocked, 'A USER_MODE query on the sensitive field must fail');
        }
    }

    @IsTest
    static void bulkTwoHundredRequestsStayWithinLimits() {
        Account acc = [SELECT Id FROM Account WITH SYSTEM_MODE LIMIT 1];
        List<Case> bulkCases = new List<Case>();
        for (Integer i = 0; i < 200; i++) {
            bulkCases.add(new Case(AccountId = acc.Id, Subject = 'Bulk ' + i, Status = 'New', Hal_Visibility__c = 'Standard'));
        }
        Database.insert(bulkCases, AccessLevel.SYSTEM_MODE);
        shareWithIntegrationUser(bulkCases);
        List<HalCloseCaseAction.Request> reqs = new List<HalCloseCaseAction.Request>();
        for (Integer i = 0; i < bulkCases.size(); i++) {
            reqs.add(req(bulkCases[i].Id, RESOLUTION, 'bulk-' + i));
        }
        Integer queries;
        Integer dml;
        List<HalCloseCaseAction.Result> res;
        Test.startTest();
        System.runAs(integrationUser()) {
            Integer q0 = Limits.getQueries();
            Integer d0 = Limits.getDmlStatements();
            res = HalCloseCaseAction.closeCases(reqs);
            queries = Limits.getQueries() - q0;
            dml = Limits.getDmlStatements() - d0;
        }
        Test.stopTest();
        Assert.areEqual(200, res.size());
        for (HalCloseCaseAction.Result r : res) {
            Assert.areEqual('CLOSED', r.code, r.message);
        }
        Assert.isTrue(queries <= 3, 'Expected constant query count, got ' + queries);
        Assert.isTrue(dml <= 3, 'Expected constant DML count, got ' + dml);
        Assert.areEqual(200, [SELECT COUNT() FROM Case WHERE Subject LIKE 'Bulk %' AND Status = 'Closed' WITH SYSTEM_MODE]);
    }

    @IsTest
    static void emptyInputReturnsEmptyList() {
        Assert.areEqual(0, HalCloseCaseAction.closeCases(new List<HalCloseCaseAction.Request>()).size());
        Assert.areEqual(0, HalCaseResolutionService.closeCases(null).size());
    }
}

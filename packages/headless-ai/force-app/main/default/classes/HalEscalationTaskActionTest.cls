@IsTest
private class HalEscalationTaskActionTest {
    private static List<Case> makeCases(Integer n, String visibility) {
        List<Case> cases = new List<Case>();
        for (Integer i = 0; i < n; i++) {
            cases.add(new Case(Subject = 'Escalation test ' + i, Status = 'Working', Priority = 'Medium', Origin = 'Web', Hal_Visibility__c = visibility));
        }
        Database.insert(cases, AccessLevel.SYSTEM_MODE);
        return cases;
    }

    private static void share(List<Case> cases, Id userId) {
        List<CaseShare> shares = new List<CaseShare>();
        for (Case c : cases) {
            shares.add(new CaseShare(CaseId = c.Id, UserOrGroupId = userId, CaseAccessLevel = 'Edit'));
        }
        Database.insert(shares, AccessLevel.SYSTEM_MODE);
    }

    private static HalEscalationTaskAction.Request req(Id caseId, String reason) {
        HalEscalationTaskAction.Request r = new HalEscalationTaskAction.Request();
        r.caseId = caseId;
        r.reason = reason;
        return r;
    }

    @IsTest
    static void createsOneHighPriorityTaskOwnedByCaseOwner() {
        User integration = HalTestUsers.createIntegrationLikeUser();
        Case c = makeCases(1, 'Standard')[0];
        share(new List<Case>{ c }, integration.Id);

        List<Id> ids;
        Test.startTest();
        System.runAs(integration) {
            ids = HalEscalationTaskAction.createReviewTasks(new List<HalEscalationTaskAction.Request>{ req(c.Id, '  Impact across three sites  ') });
        }
        Test.stopTest();

        Task t = [SELECT WhatId, OwnerId, Priority, Status, Subject, ActivityDate FROM Task WHERE Id = :ids[0] WITH SYSTEM_MODE];
        Case owner = [SELECT OwnerId FROM Case WHERE Id = :c.Id WITH SYSTEM_MODE];
        Assert.areEqual(c.Id, t.WhatId);
        Assert.areEqual(owner.OwnerId, t.OwnerId, 'Task goes to the case owner, not the integration user');
        Assert.areEqual('High', t.Priority);
        Assert.areEqual('Escalation review: Impact across three sites', t.Subject);
        Assert.areEqual(Date.today().addDays(1), t.ActivityDate);
    }

    @IsTest
    static void refusesCaseTheRunningUserCannotSee() {
        User integration = HalTestUsers.createIntegrationLikeUser();
        Case restricted = makeCases(1, 'Restricted')[0];
        Boolean thrown = false;
        Test.startTest();
        System.runAs(integration) {
            try {
                HalEscalationTaskAction.createReviewTasks(new List<HalEscalationTaskAction.Request>{ req(restricted.Id, 'Should not be allowed') });
            } catch (HalEscalationTaskAction.EscalationTaskException e) {
                thrown = true;
                Assert.areEqual('Case not found or you do not have access to it.', e.getMessage());
            }
        }
        Test.stopTest();
        Assert.isTrue(thrown, 'Expected an exception for an inaccessible case');
        Assert.areEqual(0, [SELECT COUNT() FROM Task WHERE WhatId = :restricted.Id WITH SYSTEM_MODE]);
    }

    @IsTest
    static void bulkTwoHundredRequestsUseConstantQueriesAndDml() {
        User integration = HalTestUsers.createIntegrationLikeUser();
        List<Case> cases = makeCases(200, 'Standard');
        share(cases, integration.Id);
        List<HalEscalationTaskAction.Request> reqs = new List<HalEscalationTaskAction.Request>();
        for (Case c : cases) {
            reqs.add(req(c.Id, 'Bulk escalation reason'));
        }
        Integer queries;
        Integer dml;
        Test.startTest();
        System.runAs(integration) {
            HalEscalationTaskAction.createReviewTasks(reqs);
            queries = Limits.getQueries();
            dml = Limits.getDmlStatements();
        }
        Test.stopTest();
        // Constant, not per-record. The org reported 2 SOQL queries and 2 DML statements although
        // the action issues one of each (no Task/Case triggers or record-triggered flows exist in the org);
        // see docs/ai-experiment-log.md F11. The bound is what matters: 200 requests, <= 2 of each.
        Assert.isTrue(queries <= 2, 'Expected a constant number of queries, got ' + queries);
        Assert.isTrue(dml <= 2, 'Expected a constant number of DML statements, got ' + dml);
        Assert.areEqual(200, [SELECT COUNT() FROM Task WHERE WhatId IN :cases WITH SYSTEM_MODE]);
    }
}

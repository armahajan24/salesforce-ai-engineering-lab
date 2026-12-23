/** Hidden acceptance test for benchmark task T3 (never shown to the model). */
@isTest
private class TkBenchT3AcceptanceTest {
    @isTest
    static void escalatesTwoHundredCasesInOneTransaction() {
        List<Account> accounts = new List<Account>{
            new Account(Name = 'TK Bench Hot', Rating = 'Hot'),
            new Account(Name = 'TK Bench Cold', Rating = 'Cold')
        };
        insert accounts;
        List<Case> cases = new List<Case>();
        for (Integer i = 0; i < 200; i++) {
            cases.add(new Case(Subject = 'TK Bench ' + i, Priority = 'Low', Origin = 'Web', AccountId = accounts[Math.mod(i, 2)].Id));
        }
        insert cases;
        Test.startTest();
        TkCaseEscalationService.escalate(cases);
        Test.stopTest();
        Assert.areEqual(100, [SELECT COUNT() FROM Case WHERE Id IN :cases AND Priority = 'High'], 'hot-account cases escalated');
        Assert.areEqual(100, [SELECT COUNT() FROM Case WHERE Id IN :cases AND Priority = 'Low'], 'cold-account cases unchanged');
        Assert.areEqual(200, [SELECT COUNT() FROM CaseComment WHERE ParentId IN :cases AND CommentBody = 'Escalation reviewed'], 'one comment per case');
    }

    @isTest
    static void caseWithoutAccountDoesNotThrow() {
        Case c = new Case(Subject = 'TK Bench no account', Priority = 'Low', Origin = 'Web');
        insert c;
        Test.startTest();
        TkCaseEscalationService.escalate(new List<Case>{ c });
        Test.stopTest();
        Assert.areEqual('Low', [SELECT Priority FROM Case WHERE Id = :c.Id].Priority, 'unchanged');
        Assert.areEqual(1, [SELECT COUNT() FROM CaseComment WHERE ParentId = :c.Id], 'comment still added');
    }
}

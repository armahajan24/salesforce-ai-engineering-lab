@isTest
private class TkCaseEscalationServiceTest {
    @isTest
    static void escalatesHotAccountCase() {
        Account a = new Account(Name = 'TK Ref', Rating = 'Hot');
        insert a;
        Case c = new Case(Subject = 'TK Ref', Priority = 'Low', Origin = 'Web', AccountId = a.Id);
        insert c;
        TkCaseEscalationService.escalate(new List<Case>{ c });
        Assert.areEqual('High', [SELECT Priority FROM Case WHERE Id = :c.Id].Priority, 'escalated');
    }
}

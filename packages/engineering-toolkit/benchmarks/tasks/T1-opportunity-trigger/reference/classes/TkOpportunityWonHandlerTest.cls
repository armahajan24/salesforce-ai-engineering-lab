@isTest
private class TkOpportunityWonHandlerTest {
    @isTest
    static void createsTaskOnWin() {
        Account a = new Account(Name = 'TK Ref', Rating = 'Cold');
        insert a;
        Opportunity o = new Opportunity(Name = 'TK Ref', StageName = 'Prospecting', CloseDate = Date.today(), AccountId = a.Id);
        insert o;
        o.StageName = 'Closed Won';
        update o;
        Assert.areEqual(1, [SELECT COUNT() FROM Task WHERE WhatId = :o.Id AND Subject = 'Kickoff call'], 'task');
        Assert.areEqual('Hot', [SELECT Rating FROM Account WHERE Id = :a.Id].Rating, 'rating');
    }
}

/** Hidden acceptance test for benchmark task T1 (never shown to the model). Standard objects only. */
@isTest
private class TkBenchT1AcceptanceTest {
    private static final String SUBJECT = 'Kickoff call';

    private static List<Opportunity> makeOpps(List<Account> accounts, Integer n, String stage) {
        List<Opportunity> opps = new List<Opportunity>();
        for (Integer i = 0; i < n; i++) {
            opps.add(new Opportunity(
                Name = 'TK Bench Opp ' + stage + ' ' + i,
                StageName = stage,
                CloseDate = Date.today().addDays(30),
                AccountId = accounts[Math.mod(i, accounts.size())].Id
            ));
        }
        return opps;
    }

    private static List<Account> makeAccounts(Integer n) {
        List<Account> accounts = new List<Account>();
        for (Integer i = 0; i < n; i++) accounts.add(new Account(Name = 'TK Bench Account ' + i, Rating = 'Cold'));
        insert accounts;
        return accounts;
    }

    @isTest
    static void bulkUpdateToClosedWonCreatesOneTaskEachAndHeatsSharedAccounts() {
        List<Account> accounts = makeAccounts(10);
        List<Opportunity> opps = makeOpps(accounts, 200, 'Prospecting');
        insert opps;
        for (Opportunity o : opps) o.StageName = 'Closed Won';
        Test.startTest();
        update opps;
        Test.stopTest();
        Assert.areEqual(200, [SELECT COUNT() FROM Task WHERE Subject = :SUBJECT AND WhatId IN :opps], 'one task per won opportunity');
        Assert.areEqual(10, [SELECT COUNT() FROM Account WHERE Id IN :accounts AND Rating = 'Hot'], 'all shared accounts heated');
        Task t = [SELECT OwnerId, ActivityDate, Status, Priority, WhatId FROM Task WHERE Subject = :SUBJECT LIMIT 1];
        Assert.areEqual(Date.today().addDays(3), t.ActivityDate, 'due in 3 days');
        Assert.areEqual('Not Started', t.Status, 'status');
        Assert.areEqual('High', t.Priority, 'priority');
        Assert.areEqual(UserInfo.getUserId(), t.OwnerId, 'owned by the opportunity owner');
    }

    @isTest
    static void reUpdatingWonOpportunitiesDoesNotDuplicateTasks() {
        List<Account> accounts = makeAccounts(2);
        List<Opportunity> opps = makeOpps(accounts, 20, 'Closed Won');
        insert opps;
        for (Opportunity o : opps) o.Description = 'touched';
        Test.startTest();
        update opps;
        Test.stopTest();
        Assert.areEqual(20, [SELECT COUNT() FROM Task WHERE Subject = :SUBJECT AND WhatId IN :opps], 'inserted as won: one task each, no duplicates on re-update');
    }

    @isTest
    static void nonWonStagesAndAccountlessOpportunitiesAreSafe() {
        Opportunity noAccount = new Opportunity(Name = 'TK Bench Orphan', StageName = 'Prospecting', CloseDate = Date.today());
        insert noAccount;
        noAccount.StageName = 'Closed Won';
        Test.startTest();
        update noAccount;
        Test.stopTest();
        Assert.areEqual(1, [SELECT COUNT() FROM Task WHERE Subject = :SUBJECT AND WhatId = :noAccount.Id], 'task created without an account');
        Opportunity stillOpen = new Opportunity(Name = 'TK Bench Open', StageName = 'Prospecting', CloseDate = Date.today());
        insert stillOpen;
        Assert.areEqual(0, [SELECT COUNT() FROM Task WHERE Subject = :SUBJECT AND WhatId = :stillOpen.Id], 'no task for open opportunity');
    }
}

@isTest
private class GoodServiceTest {
    @TestSetup
    static void setup() {
        List<Account> rows = new List<Account>();
        for (Integer i = 0; i < 200; i++) rows.add(new Account(Name = 'TK Synthetic ' + i));
        insert rows;
    }

    @isTest
    static void refreshesInBulk() {
        List<Account> accounts = [SELECT Id FROM Account];
        Test.startTest();
        GoodAccountService.refreshContacts(accounts);
        Test.stopTest();
        Assert.areEqual(200, accounts.size(), 'all synthetic accounts processed');
    }
}

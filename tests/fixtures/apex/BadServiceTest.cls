@isTest(SeeAllData=true) // expect: test-see-all-data
private class BadServiceTest { // expect: test-without-assertions@1
    @isTest
    static void runsWithoutChecking() {
        Account a = new Account(Name = 'Synthetic', OwnerId = '005000000000001AAA'); // expect: hardcoded-id
        insert a;
        GoodAccountService.refreshContacts(new List<Account>{ a });
    }
}

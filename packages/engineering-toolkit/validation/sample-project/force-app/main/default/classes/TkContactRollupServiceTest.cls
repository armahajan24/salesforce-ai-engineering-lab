@isTest
private class TkContactRollupServiceTest {
    private static final Integer RECORD_COUNT = 200;

    @TestSetup
    static void setup() {
        List<Account> accounts = new List<Account>();
        for (Integer i = 0; i < RECORD_COUNT; i++) {
            accounts.add(new Account(Name = 'TK Synthetic Account ' + i));
        }
        insert accounts;
        List<Contact> contacts = new List<Contact>();
        for (Account a : accounts) {
            contacts.add(new Contact(LastName = 'TK Synthetic', AccountId = a.Id));
            contacts.add(new Contact(LastName = 'TK Synthetic 2', AccountId = a.Id));
        }
        insert contacts;
    }

    @isTest
    static void stampsCountsForTwoHundredAccounts() {
        List<Account> accounts = [SELECT Id FROM Account WHERE Name LIKE 'TK Synthetic Account%'];
        Test.startTest();
        TkContactRollupService.stampContactCounts(accounts);
        Test.stopTest();
        Integer stamped = 0;
        for (Account a : [SELECT Description FROM Account WHERE Id IN :accounts]) {
            Assert.areEqual('TK contacts: 2', a.Description, 'each synthetic account has two contacts');
            stamped++;
        }
        Assert.areEqual(RECORD_COUNT, stamped, 'all accounts processed in one transaction');
    }

    @isTest
    static void accountWithoutContactsGetsZero() {
        Account lonely = new Account(Name = 'TK Synthetic Lonely');
        insert lonely;
        Test.startTest();
        TkContactRollupService.stampContactCounts(new List<Account>{ lonely });
        Test.stopTest();
        Assert.areEqual('TK contacts: 0', [SELECT Description FROM Account WHERE Id = :lonely.Id].Description, 'zero contacts stamped');
    }

    @isTest
    static void emptyInputIsANoOp() {
        Test.startTest();
        TkContactRollupService.stampContactCounts(new List<Account>());
        Integer queries = Limits.getQueries();
        Integer dmlStatements = Limits.getDmlStatements();
        Test.stopTest();
        // Description is a Long Text Area and cannot be filtered in SOQL, so assert on limits instead.
        Assert.areEqual(0, queries, 'no SOQL for empty input');
        Assert.areEqual(0, dmlStatements, 'no DML for empty input');
    }
}

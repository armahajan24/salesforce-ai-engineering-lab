@IsTest
private class CaseServiceTest {
    @IsTest
    static void setsSlaDueOnInsertForPlatinumHigh() {
        Account acc = TestDataFactory.platinumAccount();
        List<Case> cases = TestDataFactory.highPriorityCases(acc.Id, 200);
        Test.startTest();
        insert cases;
        Test.stopTest();
        for (Case c : [SELECT SLA_Due_At__c FROM Case WHERE AccountId = :acc.Id]) {
            Assert.isNotNull(c.SLA_Due_At__c, 'SLA date should be set');
        }
    }

    @IsTest
    static void stampsFirstResponse() {
        Account acc = TestDataFactory.platinumAccount();
        List<Case> cases = TestDataFactory.highPriorityCases(acc.Id, 1);
        insert cases;
        cases[0].Status = 'Working';
        update cases;
        Case c = [SELECT First_Response_At__c FROM Case WHERE Id = :cases[0].Id];
        Assert.isNotNull(c.First_Response_At__c, 'first response should be stamped');
    }
}

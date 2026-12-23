@IsTest
private class CaseSlaMonitorBatchTest {
    @IsTest
    static void flagsOverdueCases() {
        Account acc = TestDataFactory.platinumAccount();
        List<Case> cases = TestDataFactory.highPriorityCases(acc.Id, 5);
        insert cases;
        for (Case c : cases) {
            c.SLA_Due_At__c = Datetime.now().addHours(-1);
        }
        TriggerHandler.bypass('CaseTriggerHandler');
        update cases;
        TriggerHandler.clearBypass('CaseTriggerHandler');
        Test.startTest();
        Database.executeBatch(new CaseSlaMonitorBatch());
        Test.stopTest();
        Assert.areEqual(5, [SELECT COUNT() FROM Case WHERE Escalated__c = true], 'all overdue cases flagged');
    }
}

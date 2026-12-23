@IsTest
private class SrmRequestIntakeFlowTest {
    private static Decimal hoursBetween(Datetime started, Datetime due) {
        Assert.isNotNull(due, 'The flow sets a due date');
        return (Decimal.valueOf(due.getTime() - started.getTime()) / 3600000).setScale(1);
    }

    private static Decimal hoursUntilDue(Id requestId, Datetime started) {
        return hoursBetween(started, [SELECT Due_At__c FROM SRM_Service_Request__c WHERE Id = :requestId WITH SYSTEM_MODE].Due_At__c);
    }

    @IsTest
    static void setsDueDateFromPriority() {
        Map<String, Decimal> expected = new Map<String, Decimal>{ 'Critical' => 4, 'High' => 8, 'Medium' => 24, 'Low' => 72 };
        List<SRM_Service_Request__c> rows = new List<SRM_Service_Request__c>();
        for (String priority : expected.keySet()) {
            rows.add(new SRM_Service_Request__c(Subject__c = priority, Priority__c = priority));
        }
        Datetime started = System.now();
        insert as system rows;
        for (SRM_Service_Request__c row : [SELECT Priority__c, Due_At__c FROM SRM_Service_Request__c WHERE Id IN :rows WITH SYSTEM_MODE]) {
            Assert.areEqual(expected.get(row.Priority__c), hoursBetween(started, row.Due_At__c), row.Priority__c);
        }
    }

    @IsTest
    static void recalculatesOnlyWhenPriorityChanges() {
        SRM_Service_Request__c row = new SRM_Service_Request__c(Subject__c = 'Escalates', Priority__c = 'Low');
        Datetime started = System.now();
        insert as system row;
        update as system new SRM_Service_Request__c(Id = row.Id, Due_At__c = started.addHours(100));
        update as system new SRM_Service_Request__c(Id = row.Id, Status__c = 'In Progress');
        Assert.areEqual(100, hoursUntilDue(row.Id, started), 'An unrelated edit keeps a manual due date');
        update as system new SRM_Service_Request__c(Id = row.Id, Priority__c = 'Critical');
        Assert.areEqual(4, hoursUntilDue(row.Id, started));
    }
}

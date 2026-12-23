@IsTest
private class SrmRequestControllerTest {
    private static void createRequests() {
        insert as system new List<SRM_Service_Request__c>{
            new SRM_Service_Request__c(Subject__c = 'Low one', Category__c = 'Software', Priority__c = 'Low'),
            new SRM_Service_Request__c(Subject__c = 'Critical one', Category__c = 'Access', Priority__c = 'Critical'),
            new SRM_Service_Request__c(Subject__c = 'Done', Category__c = 'Access', Priority__c = 'High', Status__c = 'Resolved', Resolution__c = 'Replaced the broken laptop dock.')
        };
    }

    private static Set<String> subjects(List<SRM_Service_Request__c> rows) {
        Set<String> out = new Set<String>();
        for (SRM_Service_Request__c row : rows) {
            out.add(row.Subject__c);
        }
        return out;
    }

    @IsTest
    static void returnsOpenRequestsMostUrgentFirst() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            createRequests();
            List<SRM_Service_Request__c> rows = SrmRequestController.getOpenRequests(null);
            Set<String> found = subjects(rows);
            Assert.isTrue(found.contains('Low one') && found.contains('Critical one'));
            Assert.isFalse(found.contains('Done'), 'Resolved requests are not in the queue');
            Datetime previous = null;
            for (SRM_Service_Request__c row : rows) {
                Assert.isTrue(previous == null || row.Due_At__c == null || row.Due_At__c >= previous, 'Sorted by due date');
                previous = row.Due_At__c;
            }
        }
    }

    @IsTest
    static void filtersByPriorityWithoutAllowingInjection() {
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            createRequests();
            Assert.isTrue(subjects(SrmRequestController.getOpenRequests('Critical')).contains('Critical one'));
            Assert.isFalse(subjects(SrmRequestController.getOpenRequests('Critical')).contains('Low one'));
            Assert.areEqual(0, SrmRequestController.getOpenRequests('x\' OR Name != \'').size());
        }
    }

    @IsTest
    static void respectsRecordSharing() {
        createRequests();
        System.runAs(SrmTestUsers.create('SRM_Agent')) {
            Assert.areEqual(0, SrmRequestController.getOpenRequests(null).size(), 'Requests owned by someone else stay hidden');
        }
    }

    @IsTest
    static void respectsObjectAccess() {
        System.runAs(SrmTestUsers.create(null)) {
            try {
                SrmRequestController.getOpenRequests(null);
                Assert.fail('A user without object access must not get rows');
            } catch (QueryException e) {
                Assert.isTrue(e.getMessage().containsIgnoreCase('SRM_Service_Request__c'), e.getMessage());
            }
        }
    }
}

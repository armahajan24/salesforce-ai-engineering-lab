/**
 * Synthetic records for tests.
 */
@IsTest
public class TestDataFactory {
    /** @return an inserted Platinum account */
    public static Account platinumAccount() {
        Account acc = new Account(Name = 'Test Platinum', Tier__c = 'Platinum', Success_Manager__c = UserInfo.getUserId());
        insert acc;
        return acc;
    }

    /** @return unsaved high-priority cases for the account */
    public static List<Case> highPriorityCases(Id accountId, Integer count) {
        List<Case> cases = new List<Case>();
        for (Integer i = 0; i < count; i++) {
            cases.add(new Case(AccountId = accountId, Priority = 'High', Status = 'New', Subject = 'Test ' + i));
        }
        return cases;
    }
}

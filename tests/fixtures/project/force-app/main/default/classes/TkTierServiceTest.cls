@isTest
private class TkTierServiceTest {
    @isTest
    static void returnsGold() {
        insert new Account(Name = 'TK Synthetic', TK_Tier__c = 'Gold');
        Assert.areEqual(1, TkTierService.goldAccounts().size(), 'one gold account');
    }
}

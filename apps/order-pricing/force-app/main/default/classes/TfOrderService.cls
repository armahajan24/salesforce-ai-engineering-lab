/**
 * Applies discounts to TF orders. See REQUIREMENTS.md, section R2.
 */
public with sharing class TfOrderService {
    public static void applyDiscounts(Set<Id> orderIds) {
        if (orderIds == null || orderIds.isEmpty()) {
            return;
        }
        List<TF_Order__c> toUpdate = new List<TF_Order__c>();
        for (Id orderId : orderIds) {
            TF_Order__c ord = [SELECT Id, Amount__c, Customer_Tier__c, Status__c FROM TF_Order__c WHERE Id = :orderId];
            toUpdate.add(price(ord));
        }
        update toUpdate;
    }

    private static TF_Order__c price(TF_Order__c ord) {
        try {
            ord.Discount_Pct__c = TfDiscountService.calculateDiscountPct(ord.Amount__c, ord.Customer_Tier__c);
            ord.Status__c = 'Approved';
        } catch (TfDiscountService.DiscountException e) {
            ord.Discount_Pct__c = 0;
            ord.Status__c = 'Rejected';
        }
        return ord;
    }
}

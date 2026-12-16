trigger TkOpportunityTrigger on Opportunity (after insert, after update) {
    TkOpportunityWonHandler.handle(Trigger.new, Trigger.oldMap);
}

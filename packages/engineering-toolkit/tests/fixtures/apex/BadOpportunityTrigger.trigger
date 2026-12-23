trigger BadOpportunityTrigger on Opportunity (after update) { // expect: trigger-contains-logic
    for (Opportunity o : Trigger.new) {
        Account a = [SELECT Id FROM Account WHERE Id = :o.AccountId]; // expect: soql-in-loop, soql-missing-user-mode
        a.Description = 'Won';
        update a; // expect: dml-in-loop, dml-missing-user-mode
    }
}
